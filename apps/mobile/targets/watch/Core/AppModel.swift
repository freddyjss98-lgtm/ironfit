import CoreLocation
import Foundation
import SwiftUI
import WidgetKit

/// Estado de la app del reloj: sesión, socio, acceso, check-in y WOD de hoy.
@MainActor
final class AppModel: ObservableObject {
  enum Phase: Equatable {
    case loading
    /// Sin sesión: hay que abrir la app del iPhone.
    case needsLink
    /// La cuenta no tiene ficha de socio (staff que no entrena).
    case noMember
    case ready
    case error(String)
  }

  enum SaveOutcome {
    case sent
    /// Sin internet: quedó en la cola y se envía después.
    case queued
  }

  struct RunSaved {
    var outcome: SaveOutcome
    /// Retos que cumplió con esta carrera.
    var challenges: [String] = []
  }

  @Published var phase: Phase = .loading
  @Published var linking = false
  @Published var name = ""
  @Published var hasAccess = false
  @Published var checkedIn = false
  /// La entrada de hoy se registró sola, por ubicación.
  @Published var autoCheckedIn = false
  @Published var wod: DayWod?
  @Published var strength: StrengthData?
  @Published var pending = 0

  private(set) var memberId: String?
  private(set) var userId: String?
  private var loadedAt: Date?
  private var loadedDay = ""
  private let location = GymLocation()
  private var autoChecking = false
  private var lastAutoCheck: Date?

  private static let lastHashKey = "link.lastHash"
  private static let cacheKey = "home.cache.v1"

  /// Lo último que se cargó, para abrir sin internet.
  private struct Cache: Codable {
    var userId: String
    var memberId: String
    var name: String
    var hasAccess: Bool
    var day: String
    var checkedIn: Bool
    var wod: DayWod?
  }

  init() {
    PhoneLink.shared.onContext = { [weak self] context in
      Task { @MainActor in self?.handle(context: context) }
    }
    PhoneLink.shared.activate()
    ArrivalNotice.shared.onArrive = { [weak self] in
      Task { @MainActor in await self?.autoCheckIn() }
    }
  }

  // MARK: - Enlace con el iPhone

  private func handle(context: [String: Any]) {
    guard let kind = context["kind"] as? String else { return }
    if kind == "logout" {
      forgetUnsavedRun()
      Task { await signOut() }
      return
    }
    guard kind == "link",
      let hash = context["tokenHash"] as? String,
      let url = context["url"] as? String,
      let anonKey = context["anonKey"] as? String,
      let uid = context["userId"] as? String
    else { return }
    Task { await link(hash: hash, server: ServerConfig(url: url, anonKey: anonKey), userId: uid) }
  }

  private func link(hash: String, server: ServerConfig, userId uid: String) async {
    let current = await Supabase.shared.userId
    if current == uid, await Supabase.shared.isLinked {
      // Ya conectado con esa cuenta.
      PhoneLink.shared.report(linkedUserId: uid, needsLink: false)
      if phase != .ready { await refresh() }
      return
    }
    // Cada enlace sirve una sola vez: no reintentar el mismo.
    if UserDefaults.standard.string(forKey: Self.lastHashKey) == hash { return }
    UserDefaults.standard.set(hash, forKey: Self.lastHashKey)

    linking = true
    defer { linking = false }
    if current != nil && current != uid {
      // Otra cuenta en el iPhone: se olvida todo lo de la anterior.
      forgetUnsavedRun()
      await clearLocal()
    }
    do {
      _ = try await Supabase.shared.link(tokenHash: hash, server: server)
      PhoneLink.shared.report(linkedUserId: uid, needsLink: false)
      await refresh(force: true)
    } catch {
      PhoneLink.shared.report(linkedUserId: nil, needsLink: true)
      phase = .needsLink
    }
  }

  /// La carrera que quedó sin guardar era de la cuenta anterior.
  private func forgetUnsavedRun() {
    if RunManager.shared.phase == .finished { RunManager.shared.reset() }
  }

  private func clearLocal() async {
    await Supabase.shared.signOut()
    Outbox.clear()
    UserDefaults.standard.removeObject(forKey: Self.cacheKey)
    Snapshot.clear()
    WidgetCenter.shared.reloadAllTimelines()
    memberId = nil
    userId = nil
    name = ""
    hasAccess = false
    checkedIn = false
    autoCheckedIn = false
    lastAutoCheck = nil
    wod = nil
    strength = nil
    pending = 0
    loadedAt = nil
  }

  func signOut() async {
    await clearLocal()
    phase = .needsLink
    PhoneLink.shared.report(linkedUserId: nil, needsLink: true)
  }

  // MARK: - Datos

  /// Al volver a la app: recarga si cambió el día o pasaron unos minutos.
  func refreshIfStale() async {
    let stale = loadedAt.map { Date().timeIntervalSince($0) > 300 } ?? true
    if stale || loadedDay != ECDate.today() || phase != .ready { await refresh() }
  }

  func refresh(force: Bool = false) async {
    guard await Supabase.shared.isLinked, let uid = await Supabase.shared.userId else {
      phase = .needsLink
      // Si el iPhone ya mandó un enlace antes de abrir la app, se usa.
      handle(context: PhoneLink.shared.lastContext)
      PhoneLink.shared.report(linkedUserId: nil, needsLink: true)
      return
    }
    userId = uid
    if phase != .ready && !restoreCache(userId: uid) { phase = .loading }

    do {
      guard let member = try await API.member(userId: uid) else {
        phase = .noMember
        return
      }
      memberId = member.id
      name = member.full_name
      async let access = API.hasAccess(memberId: member.id)
      async let checked = API.checkedInToday(memberId: member.id)
      async let day = API.todayWod()
      hasAccess = try await access
      checkedIn = (try? await checked) ?? false
      wod = (try? await day) ?? nil
      loadedAt = Date()
      loadedDay = ECDate.today()
      phase = .ready
      saveCache()
      writeSnapshot()
      PhoneLink.shared.report(linkedUserId: uid, needsLink: false)
      await flushOutbox()
      Task { await autoCheckIn() }
    } catch APIError.sessionEnded {
      await signOut()
    } catch APIError.notLinked {
      phase = .needsLink
    } catch {
      if phase != .ready { phase = .error(error.localizedDescription) }
    }
  }

  func flushOutbox() async {
    pending = Outbox.all().count
    guard pending > 0 else { return }
    _ = await Outbox.flush()
    pending = Outbox.all().count
  }

  private func saveCache() {
    guard let userId, let memberId else { return }
    let cache = Cache(
      userId: userId, memberId: memberId, name: name, hasAccess: hasAccess, day: ECDate.today(),
      checkedIn: checkedIn, wod: wod)
    if let data = try? JSONEncoder().encode(cache) { UserDefaults.standard.set(data, forKey: Self.cacheKey) }
  }

  /// Muestra lo último guardado mientras carga (o si no hay internet).
  private func restoreCache(userId uid: String) -> Bool {
    guard let data = UserDefaults.standard.data(forKey: Self.cacheKey),
      let cache = try? JSONDecoder().decode(Cache.self, from: data),
      cache.userId == uid
    else { return false }
    memberId = cache.memberId
    name = cache.name
    hasAccess = cache.hasAccess
    let sameDay = cache.day == ECDate.today()
    checkedIn = sameDay && cache.checkedIn
    wod = sameDay ? cache.wod : nil
    phase = .ready
    return true
  }

  private func writeSnapshot() {
    let main = wod?.main
    Snapshot(
      date: ECDate.today(), title: main?.title ?? "", line: main?.lines.first ?? "", checkedIn: checkedIn,
      hasWod: wod != nil
    ).save()
    WidgetCenter.shared.reloadAllTimelines()
  }

  // MARK: - Acciones

  func checkIn() async throws {
    try await API.checkIn()
    autoCheckedIn = false
    markCheckedIn()
  }

  private func markCheckedIn() {
    checkedIn = true
    saveCache()
    writeSnapshot()
  }

  /// Registra la entrada sola si el reloj está en el gimnasio (o si se tocó el
  /// aviso de llegada). Se prende y se apaga en el perfil de la app del iPhone.
  /// Si algo falla no avisa: queda el botón "Llegué al gym".
  func autoCheckIn() async {
    guard phase == .ready, hasAccess, !checkedIn, !autoChecking else { return }
    let notice = ArrivalNotice.shared
    if !notice.isRecent, let last = lastAutoCheck, Date().timeIntervalSince(last) < 60 { return }
    autoChecking = true
    defer { autoChecking = false }
    lastAutoCheck = Date()
    do {
      let zone = try await API.checkInZone()
      if let source = zone.today_source {
        // Ya la registró el iPhone o recepción.
        autoCheckedIn = source == "ubicacion"
        markCheckedIn()
        return
      }
      guard zone.auto == true, zone.active, zone.open else { return }
      if !notice.isRecent {
        let here = await location.current()
        let inside =
          here.map {
            zone.contains(
              latitude: $0.coordinate.latitude, longitude: $0.coordinate.longitude,
              accuracy: $0.horizontalAccuracy)
          } ?? false
        // Puede tocar el aviso mientras se busca la ubicación.
        guard inside || notice.isRecent else { return }
      }
      guard !checkedIn else { return }
      try await API.checkInByLocation()
      notice.clear()
      autoCheckedIn = true
      markCheckedIn()
      Haptics.play(.success)
    } catch {}
  }

  func saveWod(score: WodScore, heart: HeartSummary?) async throws -> SaveOutcome {
    guard let memberId, let userId else { throw APIError.notLinked }
    let date = ECDate.today()
    do {
      try await API.saveWodResult(memberId: memberId, date: date, score: score, heart: heart)
      return .sent
    } catch APIError.offline {
      Outbox.add(
        PendingWrite(kind: .wod, memberId: memberId, userId: userId, date: date, score: score, heart: heart))
      pending = Outbox.all().count
      return .queued
    }
  }

  func saveRun(_ run: RunPayload) async throws -> RunSaved {
    guard let memberId, let userId else { throw APIError.notLinked }
    do {
      return RunSaved(outcome: .sent, challenges: try await API.saveRun(run))
    } catch APIError.offline {
      Outbox.add(
        PendingWrite(kind: .run, memberId: memberId, userId: userId, date: ECDate.ymd(run.startedAt), run: run))
      pending = Outbox.all().count
      return RunSaved(outcome: .queued)
    }
  }

  func saveClass(_ clase: ClassPayload) async throws -> SaveOutcome {
    guard let memberId, let userId else { throw APIError.notLinked }
    do {
      try await API.saveClass(memberId: memberId, clase)
      return .sent
    } catch APIError.offline {
      Outbox.add(
        PendingWrite(kind: .classSession, memberId: memberId, userId: userId, date: clase.date, clase: clase))
      pending = Outbox.all().count
      return .queued
    }
  }

  /// El WOD de hoy guardado la última vez (sin esperar a la red): sirve para
  /// arrancar la clase en cuanto el iPhone abre la app del reloj.
  /// Guarda en la caché de hoy la planificación recién pedida (ClassManager).
  static func storeWod(_ wod: DayWod) {
    guard let data = UserDefaults.standard.data(forKey: cacheKey),
      var cache = try? JSONDecoder().decode(Cache.self, from: data),
      cache.day == ECDate.today()
    else { return }
    cache.wod = wod
    if let out = try? JSONEncoder().encode(cache) { UserDefaults.standard.set(out, forKey: cacheKey) }
  }

  static func cachedWod() -> DayWod? {
    guard let data = UserDefaults.standard.data(forKey: cacheKey),
      let cache = try? JSONDecoder().decode(Cache.self, from: data),
      cache.day == ECDate.today()
    else { return nil }
    return cache.wod
  }

  func loadStrength() async throws {
    guard let memberId else { throw APIError.notLinked }
    strength = try await API.strengthData(memberId: memberId)
  }

  func saveStrength(sets: [LoggedSet], heart: HeartSummary?) async throws -> SaveOutcome {
    guard let memberId, let userId else { throw APIError.notLinked }
    let date = ECDate.today()
    do {
      try await API.saveStrength(memberId: memberId, userId: userId, date: date, sets: sets, heart: heart)
      strength = nil  // se recarga con la sesión nueva para precargar la próxima vez
      return .sent
    } catch APIError.offline {
      Outbox.add(
        PendingWrite(kind: .strength, memberId: memberId, userId: userId, date: date, sets: sets, heart: heart))
      pending = Outbox.all().count
      return .queued
    }
  }
}
