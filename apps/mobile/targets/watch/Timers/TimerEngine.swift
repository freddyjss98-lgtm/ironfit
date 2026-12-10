import Foundation
import UserNotifications
import WatchKit

enum TimerKind: String, CaseIterable, Identifiable, Hashable {
  case amrap, emom, forTime, tabata

  var id: String { rawValue }

  var title: String {
    switch self {
    case .amrap: return "AMRAP"
    case .emom: return "EMOM"
    case .forTime: return "For Time"
    case .tabata: return "Tabata"
    }
  }

  var hint: String {
    switch self {
    case .amrap: return "Rondas en un tiempo"
    case .emom: return "Cada minuto"
    case .forTime: return "Lo antes posible"
    case .tabata: return "20\" trabajo · 10\" descanso"
    }
  }
}

/// Configuración de un cronómetro de WOD.
struct TimerPlan: Hashable {
  var kind: TimerKind
  /// AMRAP: duración. EMOM: total. For Time: tope (0 = sin tope).
  var minutes: Int
  /// EMOM: cada cuántos segundos (60 = cada minuto).
  var intervalSeconds = 60
  /// Tabata.
  var workSeconds = 20
  var restSeconds = 10
  var rounds = 8

  /// Duración total en segundos (nil = For Time sin tope).
  var totalSeconds: Int? {
    switch kind {
    case .amrap, .emom: return minutes * 60
    case .forTime: return minutes > 0 ? minutes * 60 : nil
    case .tabata: return rounds * (workSeconds + restSeconds)
    }
  }

  static func defaults(_ kind: TimerKind) -> TimerPlan {
    switch kind {
    case .amrap: return TimerPlan(kind: .amrap, minutes: 12)
    case .emom: return TimerPlan(kind: .emom, minutes: 10)
    case .forTime: return TimerPlan(kind: .forTime, minutes: 0)
    case .tabata: return TimerPlan(kind: .tabata, minutes: 4)
    }
  }
}

/// Cuenta regresiva antes de empezar un WOD.
let timerPrepSeconds = 10
/// Id de la notificación de respaldo del descanso.
let restNotificationId = "rest-timer"

enum Haptics {
  static func play(_ type: WKHapticType) {
    WKInterfaceDevice.current().play(type)
  }
}

/// Reloj de un WOD: cuenta regresiva de 10", luego el formato elegido, con
/// vibraciones en cada cambio. Se calcula con fechas (no sumando ticks), así
/// que no se desfasa si el sistema retrasa el temporizador.
@MainActor
final class TimerRun: ObservableObject {
  enum Phase: Equatable {
    case countdown, running, paused, finished
  }

  let plan: TimerPlan

  @Published private(set) var phase: Phase = .countdown
  /// Segundos de WOD transcurridos (sin contar la cuenta regresiva ni pausas).
  @Published private(set) var elapsed: Int = 0
  @Published private(set) var prepLeft: Int = timerPrepSeconds
  /// AMRAP: rondas que va marcando el socio.
  @Published var rounds = 0
  /// For Time: terminó por llegar al tope.
  @Published private(set) var capped = false

  private var startDate = Date()
  private var pausedAt: Date?
  private var pausedTotal: TimeInterval = 0
  private var timer: Timer?
  private var lastSecond = -1

  init(plan: TimerPlan) {
    self.plan = plan
  }

  func start() {
    startDate = Date()
    phase = .countdown
    Haptics.play(.start)
    timer?.invalidate()
    timer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] _ in
      Task { @MainActor in self?.tick() }
    }
  }

  func pause() {
    guard phase == .running else { return }
    pausedAt = Date()
    phase = .paused
  }

  func resume() {
    guard phase == .paused, let pausedAt else { return }
    pausedTotal += Date().timeIntervalSince(pausedAt)
    self.pausedAt = nil
    phase = .running
  }

  /// For Time: el socio terminó. Otros formatos: corta antes de tiempo.
  func finish() {
    guard phase != .finished else { return }
    timer?.invalidate()
    timer = nil
    phase = .finished
    Haptics.play(.success)
  }

  func cancel() {
    timer?.invalidate()
    timer = nil
  }

  func addRound() {
    rounds += 1
    Haptics.play(.click)
  }

  func removeRound() {
    rounds = max(0, rounds - 1)
  }

  // MARK: - Lo que se muestra

  /// Número grande de la pantalla.
  var display: String {
    switch phase {
    case .countdown: return "\(prepLeft)"
    default: break
    }
    switch plan.kind {
    case .amrap:
      return formatClock((plan.totalSeconds ?? 0) - elapsed)
    case .forTime:
      return formatClock(elapsed)
    case .emom:
      let interval = max(1, plan.intervalSeconds)
      return formatClock(interval - elapsed % interval)
    case .tabata:
      return "\(tabataState.2)"
    }
  }

  /// Línea de abajo: "Ronda 3 de 10", "Trabajo", "Tope 15:00"…
  var detail: String {
    if phase == .countdown { return "Prepárate" }
    switch plan.kind {
    case .amrap:
      return "\(rounds) rondas"
    case .forTime:
      if let total = plan.totalSeconds { return "Tope \(formatClock(total))" }
      return "Sin tope"
    case .emom:
      let interval = max(1, plan.intervalSeconds)
      let total = max(1, (plan.totalSeconds ?? interval) / interval)
      return "Ronda \(min(total, elapsed / interval + 1)) de \(total)"
    case .tabata:
      let (round, inWork, _) = tabataState
      return "\(inWork ? "Trabajo" : "Descanso") · \(round)/\(plan.rounds)"
    }
  }

  /// Tabata: ronda (1…), si está en trabajo y segundos que le quedan al tramo.
  var tabataState: (Int, Bool, Int) {
    let cycle = max(1, plan.workSeconds + plan.restSeconds)
    let round = min(plan.rounds, elapsed / cycle + 1)
    let inCycle = elapsed % cycle
    if inCycle < plan.workSeconds { return (round, true, plan.workSeconds - inCycle) }
    return (round, false, cycle - inCycle)
  }

  var isResting: Bool { plan.kind == .tabata && phase == .running && !tabataState.1 }

  // MARK: - Tic

  private func tick() {
    let now = Date()
    let sinceStart = now.timeIntervalSince(startDate)

    if phase == .countdown {
      let left = timerPrepSeconds - Int(sinceStart)
      if left != prepLeft {
        prepLeft = max(0, left)
        if left <= 3 && left > 0 { Haptics.play(.click) }
      }
      if left <= 0 {
        phase = .running
        startDate = now
        pausedTotal = 0
        elapsed = 0
        lastSecond = 0
        Haptics.play(.start)
      }
      return
    }
    guard phase == .running else { return }

    let seconds = Int(now.timeIntervalSince(startDate) - pausedTotal)
    guard seconds != lastSecond else { return }
    lastSecond = seconds
    elapsed = seconds
    cue(at: seconds)

    if let total = plan.totalSeconds, seconds >= total {
      elapsed = total
      if plan.kind == .forTime { capped = true }
      timer?.invalidate()
      timer = nil
      phase = .finished
      Haptics.play(.stop)
    }
  }

  /// Vibraciones: 3-2-1 antes de cada cambio y una señal al empezar cada tramo.
  private func cue(at seconds: Int) {
    switch plan.kind {
    case .amrap, .forTime:
      if let total = plan.totalSeconds {
        let left = total - seconds
        if left > 0 && left <= 3 { Haptics.play(.click) }
        if left == 60 { Haptics.play(.notification) }
      }
      if seconds > 0 && seconds % 60 == 0 && plan.kind == .amrap { Haptics.play(.directionUp) }
    case .emom:
      let interval = max(1, plan.intervalSeconds)
      let left = interval - seconds % interval
      if seconds > 0 && seconds % interval == 0 {
        if let total = plan.totalSeconds, seconds < total { Haptics.play(.start) }
      } else if left <= 3 {
        Haptics.play(.click)
      }
    case .tabata:
      let cycle = max(1, plan.workSeconds + plan.restSeconds)
      let inCycle = seconds % cycle
      if seconds > 0 && inCycle == 0 { Haptics.play(.start) }
      if inCycle == plan.workSeconds { Haptics.play(.stop) }
      let (_, _, left) = tabataState
      if left <= 3 && left > 0 && inCycle != 0 && inCycle != plan.workSeconds { Haptics.play(.click) }
    }
  }
}

/// Descanso entre series: cuenta regresiva con vibración al final. Si la app
/// pasa a segundo plano sin entrenamiento activo, deja una notificación para
/// que el reloj avise igual.
@MainActor
final class RestTimer: ObservableObject {
  @Published private(set) var left = 0
  @Published private(set) var total = 0
  @Published private(set) var active = false

  private var endDate = Date()
  private var timer: Timer?

  func start(_ seconds: Int) {
    total = seconds
    endDate = Date().addingTimeInterval(TimeInterval(seconds))
    left = seconds
    active = true
    Haptics.play(.start)
    timer?.invalidate()
    timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
      Task { @MainActor in self?.tick() }
    }
    scheduleNotification(in: seconds)
  }

  func add(_ seconds: Int) {
    guard active else { return }
    endDate = endDate.addingTimeInterval(TimeInterval(seconds))
    total += seconds
    tick()
    scheduleNotification(in: left)
  }

  func stop() {
    timer?.invalidate()
    timer = nil
    active = false
    left = 0
    UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [restNotificationId])
  }

  private func tick() {
    let remaining = Int(ceil(endDate.timeIntervalSinceNow))
    guard remaining != left || remaining <= 0 else { return }
    left = max(0, remaining)
    if remaining > 0 && remaining <= 3 { Haptics.play(.click) }
    if remaining <= 0 {
      timer?.invalidate()
      timer = nil
      active = false
      Haptics.play(.notification)
      UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [restNotificationId])
    }
  }

  private func scheduleNotification(in seconds: Int) {
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: [restNotificationId])
    guard seconds > 0 else { return }
    center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
      guard granted else { return }
      let content = UNMutableNotificationContent()
      content.title = "Descanso terminado"
      content.body = "¡A la siguiente serie!"
      content.sound = .default
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: TimeInterval(seconds), repeats: false)
      center.add(UNNotificationRequest(identifier: restNotificationId, content: content, trigger: trigger))
    }
  }
}
