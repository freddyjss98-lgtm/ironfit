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
  enum Activity {
    /// WOD / metcon.
    case wod
    /// Pesas.
    case strength

    var hkType: HKWorkoutActivityType {
      switch self {
      case .wod: return .crossTraining
      case .strength: return .traditionalStrengthTraining
      }
    }
  }

  @Published private(set) var running = false
  @Published private(set) var heartRate: Int = 0
  @Published private(set) var kcal: Int = 0

  private let store = HKHealthStore()
  private var session: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?

  private static let bpm = HKUnit.count().unitDivided(by: .minute())

  var available: Bool { HKHealthStore.isHealthDataAvailable() }

  private func requestAuthorization() async {
    guard available else { return }
    let share: Set<HKSampleType> = [HKObjectType.workoutType()]
    let read: Set<HKObjectType> = [
      HKQuantityType(.heartRate),
      HKQuantityType(.activeEnergyBurned),
      HKObjectType.workoutType(),
    ]
    try? await store.requestAuthorization(toShare: share, read: read)
  }

  /// Empieza a medir. Si ya hay una sesión en curso no hace nada.
  func start(_ activity: Activity) async {
    guard !running, available else { return }
    await requestAuthorization()

    let configuration = HKWorkoutConfiguration()
    configuration.activityType = activity.hkType
    configuration.locationType = .indoor
    do {
      let session = try HKWorkoutSession(healthStore: store, configuration: configuration)
      let builder = session.associatedWorkoutBuilder()
      builder.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
      session.delegate = self
      builder.delegate = self
      self.session = session
      self.builder = builder
      heartRate = 0
      kcal = 0

      let startDate = Date()
      session.startActivity(with: startDate)
      try await builder.beginCollection(at: startDate)
      running = true
    } catch {
      // Sin permiso o sin sensor: se sigue sin medir.
      session = nil
      builder = nil
      running = false
    }
  }

  /// Termina, guarda en Salud y devuelve el resumen para Iron Fit.
  func finish() async -> HeartSummary? {
    guard let session, let builder else { return nil }
    session.end()
    let summary = currentSummary(builder)
    do {
      try await builder.endCollection(at: Date())
      _ = try await builder.finishWorkout()
    } catch {
      // Si no se pudo guardar en Salud, el resultado en Iron Fit se guarda igual.
    }
    reset()
    return summary.isEmpty ? nil : summary
  }

  /// Cancela sin guardar nada en Salud.
  func discard() {
    guard let session, let builder else { return }
    session.end()
    builder.discardWorkout()
    reset()
  }

  private func reset() {
    session = nil
    builder = nil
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
      if let heart { self.heartRate = heart }
      if let energy { self.kcal = energy }
    }
  }
}
