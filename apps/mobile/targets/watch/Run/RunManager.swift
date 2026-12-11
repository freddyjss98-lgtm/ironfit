import Combine
import CoreLocation
import Foundation
import HealthKit
import WatchKit

/// Lo que se guarda de una carrera en Iron Fit (RPC log_recorded_activity).
struct RunPayload: Codable {
  /// Id propio de la grabación: reintentar no la duplica.
  var id: String
  var sport: RunSport
  var startedAt: Date
  var seconds: Int
  var meters: Int
  var elevation: Int
  var route: String?
  var splits: [Int]
  var heart: HeartSummary?
}

/// La carrera en curso (o terminada sin guardar), en un archivo: si la app se
/// cierra a la mitad no se pierde lo corrido.
struct RunDraft: Codable {
  var id: String
  var sport: RunSport
  var startedAt: Date
  var elapsed: Double
  var track: RunTrack
  var heart: HeartSummary?

  private static var url: URL? {
    let manager = FileManager.default
    guard let dir = manager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
    try? manager.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("carrera.json")
  }

  static func load() -> RunDraft? {
    guard let url, let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(RunDraft.self, from: data)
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

/// Graba una carrera con el GPS del reloj, sin necesitar el iPhone cerca. El
/// pulso y mantener la app viva con la muñeca abajo los pone WorkoutManager.
@MainActor
final class RunManager: NSObject, ObservableObject {
  static let shared = RunManager()

  enum Phase: String {
    case idle, countdown, running, paused, finishing, finished
  }

  struct KmBanner: Equatable {
    let km: Int
    let seconds: Int
  }

  @Published private(set) var phase: Phase = .idle
  @Published private(set) var sport: RunSport = .run
  @Published private(set) var track = RunTrack()
  @Published private(set) var countdown = 0
  /// Precisión del GPS (m); nil mientras no hay señal.
  @Published private(set) var accuracy: Double?
  /// El socio negó la ubicación.
  @Published private(set) var denied = false
  /// Aviso del kilómetro que acaba de completar.
  @Published private(set) var kmBanner: KmBanner?
  /// Resumen del pulso, al terminar.
  @Published private(set) var heart: HeartSummary?

  private(set) var startedAt = Date()
  private var id = ""
  private var pausedTotal: TimeInterval = 0
  private var pausedAt: Date?
  private var endedElapsed: TimeInterval = 0
  /// Los puntos anteriores a este instante no cuentan (antes de empezar o en pausa).
  private var countFrom = Date()
  private var wantsGps = false
  private var countdownTask: Task<Void, Never>?
  private var autosave: Task<Void, Never>?
  private let manager = CLLocationManager()
  private var workout: WorkoutManager { .shared }

  override init() {
    super.init()
    manager.delegate = self
    if let draft = RunDraft.load() {
      // Se cerró la app sin guardar la última carrera.
      id = draft.id
      sport = draft.sport
      startedAt = draft.startedAt
      endedElapsed = draft.elapsed
      track = draft.track
      heart = draft.heart
      phase = .finished
    }
  }

  var isActive: Bool { phase == .countdown || phase == .running || phase == .paused || phase == .finishing }

  /// Segundos de carrera sin contar las pausas.
  func elapsed(at date: Date = Date()) -> TimeInterval {
    switch phase {
    case .idle, .countdown: return 0
    case .finishing, .finished: return endedElapsed
    case .running, .paused: return max(0, (pausedAt ?? date).timeIntervalSince(startedAt) - pausedTotal)
    }
  }

  /// Ritmo del momento; si casi no se mueve, el promedio (s/km).
  func pace(at date: Date = Date()) -> Double? {
    if phase == .running, let now = track.currentPace(now: date.timeIntervalSince1970) { return now }
    return averagePace(at: date)
  }

  func averagePace(at date: Date = Date()) -> Double? {
    guard track.distance >= 100 else { return nil }
    return elapsed(at: date) / (track.distance / 1000)
  }

  // MARK: - Antes de empezar

  /// Al abrir la pantalla: pide los permisos y va tomando señal.
  func prepare() async {
    guard phase == .idle else { return }
    wantsGps = true
    startGpsIfAllowed()
    await workout.requestAuthorization(outdoor: true)
  }

  /// Salió de la pantalla sin empezar.
  func leave() {
    if phase == .idle { stopGps() }
  }

  // MARK: - Controles

  func start(_ sport: RunSport) {
    guard phase == .idle, !workout.running else { return }
    self.sport = sport
    phase = .countdown
    countdown = 3
    wantsGps = true
    startGpsIfAllowed()
    countdownTask = Task {
      // Si todavía no respondió a los permisos, se espera aquí.
      await workout.requestAuthorization(outdoor: true)
      for n in [3, 2, 1] {
        guard !Task.isCancelled else { return }
        countdown = n
        Haptics.play(.click)
        try? await Task.sleep(for: .seconds(1))
      }
      guard !Task.isCancelled, phase == .countdown else { return }
      await begin()
    }
  }

  /// Se tocó "Empezar" en el iPhone (startWatchApp): abre la pantalla y arranca.
  func startFromPhone(_ configuration: HKWorkoutConfiguration) {
    guard phase == .idle, !workout.running else { return }
    Router.shared.path = [.run]
    start(RunSport(hkType: configuration.activityType))
  }

  private func begin() async {
    id = UUID().uuidString
    track = RunTrack()
    heart = nil
    kmBanner = nil
    pausedTotal = 0
    pausedAt = nil
    startedAt = Date()
    countFrom = startedAt
    phase = .running
    Haptics.play(.start)
    startGpsIfAllowed()
    draft().save()
    autosave?.cancel()
    autosave = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(30))
        guard !Task.isCancelled, let self, self.phase == .running else { continue }
        self.draft().save()
      }
    }
    await workout.start(.outdoor(sport))
  }

  func pause() {
    guard phase == .running else { return }
    pausedAt = Date()
    phase = .paused
    workout.pause()
    draft().save()
    Haptics.play(.stop)
  }

  func resume() {
    guard phase == .paused, let pausedAt else { return }
    let now = Date()
    pausedTotal += now.timeIntervalSince(pausedAt)
    self.pausedAt = nil
    countFrom = now
    track.newSegment()
    phase = .running
    workout.resume()
    Haptics.play(.start)
  }

  func finish() async {
    guard phase == .running || phase == .paused else { return }
    endedElapsed = elapsed()
    phase = .finishing
    stopGps()
    autosave?.cancel()
    draft().save()
    heart = await workout.finish()
    draft().save()
    phase = .finished
    Haptics.play(.success)
  }

  /// Cancelar la cuenta regresiva, descartar la carrera o, ya guardada, limpiar.
  func reset() {
    countdownTask?.cancel()
    autosave?.cancel()
    if phase == .running || phase == .paused { workout.discard() }
    stopGps()
    RunDraft.clear()
    phase = .idle
    track = RunTrack()
    heart = nil
    kmBanner = nil
    pausedAt = nil
    pausedTotal = 0
    endedElapsed = 0
  }

  func payload() -> RunPayload {
    RunPayload(
      id: id, sport: sport, startedAt: startedAt, seconds: max(1, Int(endedElapsed.rounded())),
      meters: Int(track.distance.rounded()), elevation: Int(track.elevation.rounded()),
      route: track.routeForStorage(), splits: track.splits, heart: heart)
  }

  private func draft() -> RunDraft {
    RunDraft(id: id, sport: sport, startedAt: startedAt, elapsed: elapsed(), track: track, heart: heart)
  }

  // MARK: - iPhone

  /// Lo que ve el iPhone mientras se corre con el reloj: el estado y los
  /// puntos nuevos desde `from` (ver modules/ironfit-watch).
  func liveState(id known: String?, from: Int) -> [String: Any] {
    guard phase != .idle else { return ["status": Phase.idle.rawValue] }
    let points = track.points
    let start = known == id ? min(max(0, from), points.count) : 0
    let end = min(points.count, start + 1500)
    var state: [String: Any] = [
      "status": phase.rawValue,
      "id": id,
      "sport": sport.rawValue,
      "elapsed": elapsed(),
      "meters": track.distance,
      "elevation": track.elevation,
      "splits": track.splits,
      "from": start,
      "to": end,
      "points": RunGeo.encode(points[start..<end].map { ($0.lat, $0.lng) }),
    ]
    if let pace = pace() { state["pace"] = pace }
    if workout.heartRate > 0, workout.running { state["hr"] = workout.heartRate }
    if let accuracy { state["accuracy"] = accuracy }
    return state
  }

  // MARK: - GPS

  private func startGpsIfAllowed() {
    switch manager.authorizationStatus {
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
    case .authorizedWhenInUse, .authorizedAlways:
      denied = false
      manager.desiredAccuracy = kCLLocationAccuracyBest
      manager.distanceFilter = kCLDistanceFilterNone
      manager.activityType = sport == .bike ? .otherNavigation : .fitness
      // Sin la llave en Info.plist, prenderlo cierra la app.
      let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]
      if modes?.contains("location") == true { manager.allowsBackgroundLocationUpdates = isActive }
      manager.startUpdatingLocation()
    default:
      denied = true
    }
  }

  private func stopGps() {
    wantsGps = false
    accuracy = nil
    manager.stopUpdatingLocation()
  }

  private func handle(_ locations: [CLLocation]) {
    guard wantsGps, let last = locations.last else { return }
    accuracy = last.horizontalAccuracy >= 0 ? last.horizontalAccuracy : nil
    guard phase == .running else { return }

    var next = track
    var changed = false
    var route: [CLLocation] = []
    for location in locations where location.timestamp >= countFrom {
      let added = next.add(
        lat: location.coordinate.latitude, lng: location.coordinate.longitude,
        altitude: location.verticalAccuracy > 0 ? location.altitude : nil,
        accuracy: location.horizontalAccuracy, time: location.timestamp.timeIntervalSince1970,
        elapsed: elapsed(at: location.timestamp))
      changed = changed || added
      if location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 50 { route.append(location) }
    }
    workout.addRoute(route)
    guard changed else { return }
    let newKm = next.splits.count > track.splits.count
    track = next
    if newKm { announceKm() }
  }

  private func announceKm() {
    guard let seconds = track.splits.last else { return }
    let banner = KmBanner(km: track.splits.count, seconds: seconds)
    kmBanner = banner
    Haptics.play(.notification)
    Task {
      try? await Task.sleep(for: .seconds(8))
      if kmBanner == banner { kmBanner = nil }
    }
  }
}

extension RunManager: CLLocationManagerDelegate {
  nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    Task { @MainActor in
      if self.wantsGps { self.startGpsIfAllowed() }
    }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    Task { @MainActor in self.handle(locations) }
  }

  // Un fallo suelto (sin señal) no detiene nada: se sigue buscando.
  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}

extension RunSport {
  init(hkType: HKWorkoutActivityType) {
    switch hkType {
    case .running: self = .run
    case .walking: self = .walk
    case .hiking: self = .hike
    case .cycling: self = .bike
    default: self = .other
    }
  }

  var hkType: HKWorkoutActivityType {
    switch self {
    case .run: return .running
    case .walk: return .walking
    case .hike: return .hiking
    case .bike: return .cycling
    case .other: return .other
    }
  }
}
