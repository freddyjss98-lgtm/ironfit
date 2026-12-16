import CoreLocation
import Foundation
import HealthKit

/// Sesión de entrenamiento de HealthKit: mide pulso y calorías, mantiene la app
/// viva con la muñeca abajo (para que los cronómetros vibren a tiempo) y al
/// terminar guarda el entrenamiento en la app Salud.
///
/// Si el socio no da permiso de Salud, los cronómetros funcionan igual (solo
/// sin pulso y mientras la pantalla esté activa).
@MainActor
final class WorkoutManager: NSObject, ObservableObject {
  static let shared = WorkoutManager()

  enum Activity {
    /// WOD / metcon.
    case wod
    /// Pesas.
    case strength
    /// Correr, caminar, montaña o bici, con GPS.
    case outdoor(RunSport)

    var hkType: HKWorkoutActivityType {
      switch self {
      case .wod: return .crossTraining
      case .strength: return .traditionalStrengthTraining
      case .outdoor(let sport): return sport.hkType
      }
    }

    var isOutdoor: Bool {
      if case .outdoor = self { return true }
      return false
    }
  }

  @Published private(set) var running = false
  @Published private(set) var heartRate: Int = 0
  @Published private(set) var kcal: Int = 0
  /// Cada lectura nueva del pulso (la usa la clase por secciones).
  var onHeartSample: ((Int, Date) -> Void)?

  private let store = HKHealthStore()
  private var session: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?
  /// El recorrido que se guarda en Salud (solo al aire libre).
  private var route: HKWorkoutRouteBuilder?
  private var routePoints = 0

  private static let bpm = HKUnit.count().unitDivided(by: .minute())

  var available: Bool { HKHealthStore.isHealthDataAvailable() }

  func requestAuthorization(outdoor: Bool) async {
    guard available else { return }
    var share: Set<HKSampleType> = [HKObjectType.workoutType()]
    var read: Set<HKObjectType> = [
      HKQuantityType(.heartRate),
      HKQuantityType(.activeEnergyBurned),
      HKObjectType.workoutType(),
    ]
    if outdoor {
      share.insert(HKSeriesType.workoutRoute())
      read.formUnion([
        HKSeriesType.workoutRoute(),
        HKQuantityType(.distanceWalkingRunning),
        HKQuantityType(.distanceCycling),
      ])
    }
    try? await store.requestAuthorization(toShare: share, read: read)
  }

  /// Empieza a medir. Si ya hay una sesión en curso no hace nada.
  func start(_ activity: Activity) async {
    guard !running, available else { return }
    await requestAuthorization(outdoor: activity.isOutdoor)
    // Salió de la pantalla mientras respondía a los permisos: no se abre nada.
    guard !Task.isCancelled, !running else { return }

    let configuration = HKWorkoutConfiguration()
    configuration.activityType = activity.hkType
    configuration.locationType = activity.isOutdoor ? .outdoor : .indoor
    do {
      let session = try HKWorkoutSession(healthStore: store, configuration: configuration)
      let builder = session.associatedWorkoutBuilder()
      builder.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
      session.delegate = self
      builder.delegate = self
      self.session = session
      self.builder = builder
      route = activity.isOutdoor ? builder.seriesBuilder(for: HKSeriesType.workoutRoute()) as? HKWorkoutRouteBuilder : nil
      routePoints = 0
      heartRate = 0
      kcal = 0

      let startDate = Date()
      session.startActivity(with: startDate)
      try await builder.beginCollection(at: startDate)
      running = true
      if Task.isCancelled { discard() }
    } catch {
      // Sin permiso o sin sensor: se sigue sin medir.
      session = nil
      builder = nil
      route = nil
      running = false
    }
  }

  func pause() { session?.pause() }

  func resume() { session?.resume() }

  /// Agrega puntos al recorrido que se guarda en Salud.
  func addRoute(_ locations: [CLLocation]) {
    guard let route, !locations.isEmpty else { return }
    routePoints += locations.count
    route.insertRouteData(locations) { _, _ in }
  }

  /// Termina, guarda en Salud y devuelve el resumen para Iron Fit.
  func finish() async -> HeartSummary? {
    guard let session, let builder else { return nil }
    session.end()
    let summary = currentSummary(builder)
    do {
      try await builder.endCollection(at: Date())
      let workout = try await builder.finishWorkout()
      if let workout, let route, routePoints > 0 {
        _ = try? await route.finishRoute(with: workout, metadata: nil)
      }
    } catch {
      // Si no se pudo guardar en Salud, el resultado en Iron Fit se guarda igual.
    }
    reset()
    return summary.isEmpty ? nil : summary
  }

  /// Marca un tramo del entrenamiento (una sección de la clase). En la app
  /// Salud se ve en "Mostrar todos los datos".
  func addSegment(title: String, start: Date, end: Date) {
    guard let builder, end > start else { return }
    let event = HKWorkoutEvent(
      type: .segment, dateInterval: DateInterval(start: start, end: end), metadata: ["IronFitSeccion": title])
    builder.addWorkoutEvents([event]) { _, _ in }
  }

  /// Varias secciones de una vez, esperando a que Salud las tenga (antes de terminar).
  func addSegments(_ list: [(title: String, start: Date, end: Date)]) async {
    guard let builder else { return }
    let events = list.filter { $0.end > $0.start }.map {
      HKWorkoutEvent(
        type: .segment, dateInterval: DateInterval(start: $0.start, end: $0.end), metadata: ["IronFitSeccion": $0.title])
    }
    guard !events.isEmpty else { return }
    try? await builder.addWorkoutEvents(events)
  }

  /// Cancela sin guardar nada en Salud.
  func discard() {
    guard let session, let builder else { return }
    session.end()
    route?.discard()
    builder.discardWorkout()
    reset()
  }

  /// La app se cerró (o se cayó) con un entrenamiento abierto: el sistema la
  /// vuelve a abrir con esa sesión todavía midiendo. Se cierra para no dejar el
  /// sensor de pulso prendido; una carrera ya quedó guardada como borrador.
  func endRecoveredSession() {
    store.recoverActiveWorkoutSession { session, _ in
      guard let session else { return }
      session.end()
      session.associatedWorkoutBuilder().discardWorkout()
    }
  }

  private func reset() {
    session = nil
    builder = nil
    route = nil
    running = false
  }

  private func currentSummary(_ builder: HKLiveWorkoutBuilder) -> HeartSummary {
    let hr = builder.statistics(for: HKQuantityType(.heartRate))
    let energy = builder.statistics(for: HKQuantityType(.activeEnergyBurned))
    let avg = hr?.averageQuantity()?.doubleValue(for: Self.bpm)
    let max = hr?.maximumQuantity()?.doubleValue(for: Self.bpm)
    let kcal = energy?.sumQuantity()?.doubleValue(for: .kilocalorie())
    // Mismos rangos que el check de la base: un valor raro del sensor no debe
    // impedir guardar el resultado.
    func inRange(_ value: Double?, _ range: ClosedRange<Int>) -> Int? {
      guard let value else { return nil }
      let n = Int(value.rounded())
      return range.contains(n) ? n : nil
    }
    return HeartSummary(
      avgHR: inRange(avg, 30...250),
      maxHR: inRange(max, 30...250),
      kcal: inRange(kcal, 1...5000)
    )
  }
}

extension WorkoutManager: HKWorkoutSessionDelegate {
  nonisolated func workoutSession(
    _ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
    from fromState: HKWorkoutSessionState, date: Date
  ) {}

  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
    Task { @MainActor in self.reset() }
  }
}

extension WorkoutManager: HKLiveWorkoutBuilderDelegate {
  nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

  nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
    var heart: Int?
    var energy: Int?
    if collectedTypes.contains(HKQuantityType(.heartRate)),
      let value = workoutBuilder.statistics(for: HKQuantityType(.heartRate))?.mostRecentQuantity()?
        .doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
    {
      heart = Int(value.rounded())
    }
    if collectedTypes.contains(HKQuantityType(.activeEnergyBurned)),
      let value = workoutBuilder.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?
        .doubleValue(for: .kilocalorie())
    {
      energy = Int(value.rounded())
    }
    Task { @MainActor in
      if let heart {
        self.heartRate = heart
        self.onHeartSample?(heart, Date())
      }
      if let energy { self.kcal = energy }
    }
  }
}
