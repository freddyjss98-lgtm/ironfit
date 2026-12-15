import Foundation
import HealthKit
import WatchKit

/// La clase en curso, en un archivo: si la app se cierra a la mitad, al volver
/// sigue en pausa donde iba (o, si ya había terminado, se puede guardar).
struct ClassDraft: Codable {
  var id: String
  var date: String
  var track: ClassTrack
  var finished: ClassPayload?
  var savedAt: Date

  private static var url: URL? {
    let manager = FileManager.default
    guard let dir = manager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
    try? manager.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("clase.json")
  }

  static func load() -> ClassDraft? {
    guard let url, let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(ClassDraft.self, from: data)
  }

  func save() {
    guard let url = Self.url, let data = try? JSONEncoder().encode(self) else { return }
    try? data.write(to: url, options: .atomic)
  }

  static func clear() {
    guard let url else { return }
    try? FileManager.default.removeItem(at: url)
  }
}

/// Clase por secciones: el socio toca "Siguiente" cada vez que el coach cambia
/// de parte (Calentamiento → Fuerza → WOD…). Una sola sesión de Salud mide toda
/// la clase; aquí se reparte el pulso y las calorías por sección.
@MainActor
final class ClassManager: ObservableObject {
  static let shared = ClassManager()

  enum Phase: String {
    case idle, running, paused, finishing, finished
  }

  @Published private(set) var phase: Phase = .idle
  @Published private(set) var track: ClassTrack?
  /// Al terminar: lo que se guarda.
  @Published private(set) var payload: ClassPayload?
  @Published var saveOutcome: AppModel.SaveOutcome?

  private(set) var id = ""
  private var date = ""
  private var autosave: Task<Void, Never>?
  private var workout: WorkoutManager { .shared }

  init() {
    if let draft = ClassDraft.load() {
      id = draft.id
      date = draft.date
      if let finished = draft.finished {
        // Terminó pero la app se cerró antes de guardarla.
        track = draft.track
        payload = finished
        phase = .finished
      } else if draft.date == ECDate.today() {
        // Se cerró a mitad de clase: queda en pausa desde lo último guardado.
        var track = draft.track
        track.pause(at: draft.savedAt)
        self.track = track
        phase = .paused
      } else {
        ClassDraft.clear()
      }
    }
    WorkoutManager.shared.onHeartSample = { [weak self] bpm, date in
      self?.addHeart(bpm, at: date)
    }
  }

  var isActive: Bool { phase == .running || phase == .paused || phase == .finishing }

  /// Títulos del WOD de hoy (o "Clase" si no hay). Como mucho 12 secciones y
  /// 60 letras por título: es el tope de wod_sessions.splits.
  static func titles(_ wod: DayWod?) -> [String] {
    let sections = (wod?.sections ?? []).filter { !$0.title.isEmpty || !$0.lines.isEmpty }
    return sections.prefix(12).enumerated().map { i, s in
      String((s.title.isEmpty ? "Parte \(i + 1)" : s.title).prefix(60))
    }
  }

  // MARK: - Controles

  func start(titles: [String]) {
    // Con otro entrenamiento abierto (carrera, cronómetro, fuerza) no se empieza.
    guard phase == .idle, !workout.running else { return }
    id = UUID().uuidString
    date = ECDate.today()
    payload = nil
    saveOutcome = nil
    let now = Date()
    track = ClassTrack(titles: titles, at: now)
    phase = .running
    Haptics.play(.start)
    saveDraft()
    startAutosave()
    Task { await workout.start(.wod) }
  }

  /// Se tocó "Empezar en mi Apple Watch" en el iPhone (startWatchApp).
  func startFromPhone(_ wod: DayWod?) {
    guard phase == .idle, !workout.running else { return }
    Router.shared.path = [.classSession]
    start(titles: Self.titles(wod))
  }

  func next() {
    guard phase == .running || phase == .paused, var track else { return }
    if track.next(at: Date(), kcal: Double(workout.kcal)) {
      segment(track, closed: track.index - 1)
      self.track = track
      if phase == .paused { resume() }
      Haptics.play(.click)
      saveDraft()
    }
  }

  func pause() {
    guard phase == .running, var track else { return }
    track.pause(at: Date())
    self.track = track
    phase = .paused
    workout.pause()
    Haptics.play(.stop)
    saveDraft()
  }

  func resume() {
    guard phase == .paused, var track else { return }
    track.resume(at: Date())
    self.track = track
    phase = .running
    Haptics.play(.start)
    // Si la app se había cerrado, la sesión de Salud ya no existe: se abre otra.
    if workout.running { workout.resume() } else { Task { await workout.start(.wod) } }
    startAutosave()
    saveDraft()
  }

  func finish() async {
    guard phase == .running || phase == .paused, var track else { return }
    let end = Date()
    track.close(at: end, kcal: Double(workout.kcal))
    segment(track, closed: track.index)
    self.track = track
    phase = .finishing
    autosave?.cancel()
    let summary = await workout.finish()
    let splits = track.output(at: end)
    let fallback = ClassTrack.totals(splits, series: track.series)
    let heart = HeartSummary(
      avgHR: summary?.avgHR ?? fallback.avgHR,
      maxHR: summary?.maxHR ?? fallback.maxHR,
      kcal: summary?.kcal ?? fallback.kcal)
    payload = ClassPayload(
      id: id, date: date, startedAt: track.startedAt, endedAt: end,
      seconds: max(1, min(21600, splits.reduce(0) { $0 + $1.seconds })),
      splits: splits, series: track.series, heart: heart.isEmpty ? nil : heart)
    phase = .finished
    saveDraft()
    Haptics.play(.success)
  }

  /// Ya se guardó (o quedó en la cola): se olvida el borrador.
  func markSaved(_ outcome: AppModel.SaveOutcome) {
    saveOutcome = outcome
    ClassDraft.clear()
  }

  /// Descartar la clase en curso, o cerrar el resumen ya guardado.
  func reset() {
    autosave?.cancel()
    if phase == .running || phase == .paused { workout.discard() }
    ClassDraft.clear()
    phase = .idle
    track = nil
    payload = nil
    saveOutcome = nil
  }

  /// Pulso y calorías de la sección actual (para el resultado del cronómetro).
  func currentHeart() -> HeartSummary? {
    guard let track else { return nil }
    let heart = track.currentHeart(kcal: Double(workout.kcal))
    return heart.isEmpty ? nil : heart
  }

  // MARK: - Internos

  private func addHeart(_ bpm: Int, at date: Date) {
    guard phase == .running, var track else { return }
    track.addHeart(bpm, at: date)
    self.track = track
  }

  /// Marca la sección en el entrenamiento de Salud (se ve en "Mostrar todos los datos").
  private func segment(_ track: ClassTrack, closed i: Int) {
    guard i >= 0, i < track.splits.count, let start = track.splits[i].start, let end = track.splits[i].end, end > start
    else { return }
    workout.addSegment(title: track.splits[i].title, start: start, end: end)
  }

  private func saveDraft() {
    guard let track else { return }
    ClassDraft(id: id, date: date, track: track, finished: payload, savedAt: Date()).save()
  }

  private func startAutosave() {
    autosave?.cancel()
    autosave = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(30))
        guard !Task.isCancelled, let self, self.phase == .running else { continue }
        self.saveDraft()
      }
    }
  }

  // MARK: - iPhone

  /// Lo que ve el iPhone mientras la clase va en el reloj (modules/ironfit-watch).
  func liveState() -> [String: Any] {
    guard phase != .idle, let track else { return ["status": Phase.idle.rawValue] }
    let now = Date()
    var state: [String: Any] = [
      "status": phase.rawValue,
      "id": id,
      "index": track.index,
      "count": track.splits.count,
      "title": track.current.title,
      "elapsed": track.elapsed(at: now),
      "sectionElapsed": track.seconds(of: track.index, at: now),
    ]
    if let next = track.nextTitle { state["next"] = next }
    if workout.running, workout.heartRate > 0 { state["hr"] = workout.heartRate }
    if workout.running, workout.kcal > 0 { state["kcal"] = workout.kcal }
    return state
  }
}
