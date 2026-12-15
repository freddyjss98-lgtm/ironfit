import HealthKit
import SwiftUI
import WatchKit

/// Recibe el "Empezar" del iPhone: el sistema abre la app del reloj con el
/// deporte elegido (ver startRun en modules/ironfit-watch).
final class AppDelegate: NSObject, WKApplicationDelegate {
  func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
    Task { @MainActor in
      // Entrenamiento funcional = "Empezar clase"; lo demás, una carrera.
      if workoutConfiguration.activityType == .crossTraining {
        ClassManager.shared.startFromPhone(AppModel.cachedWod())
      } else {
        RunManager.shared.startFromPhone(workoutConfiguration)
      }
    }
  }

  func handleActiveWorkoutRecovery() {
    Task { @MainActor in WorkoutManager.shared.endRecoveredSession() }
  }
}

@main
struct IronFitWatchApp: App {
  @WKApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @StateObject private var model = AppModel()
  @StateObject private var workout = WorkoutManager.shared
  @StateObject private var router = Router.shared
  @StateObject private var run = RunManager.shared
  @StateObject private var cls = ClassManager.shared
  @Environment(\.scenePhase) private var scenePhase

  init() {
    // Antes de que termine de abrir, o se pierde el toque que abrió la app.
    ArrivalNotice.shared.activate()
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(model)
        .environmentObject(workout)
        .environmentObject(router)
        .environmentObject(run)
        .environmentObject(cls)
        .tint(IronFit.accent)
        .onChange(of: scenePhase, initial: true) { _, phase in
          guard phase == .active else { return }
          Task {
            await model.refreshIfStale()
            await model.autoCheckIn()
          }
        }
    }
  }
}

/// Pantallas a las que se navega desde el inicio.
enum Route: Hashable {
  case wod
  case timers(TimerPlan?)
  case timer(TimerPlan)
  case result(ResultDraft)
  case strength
  case strengthSession(StrengthPlan)
  case rest
  case run
  /// Clase por secciones (ClassManager).
  case classSession

  /// Pantallas que abren un entrenamiento de Salud (pulso y luz verde).
  var usesWorkout: Bool {
    switch self {
    case .timer, .strengthSession, .run, .classSession: return true
    default: return false
    }
  }
}

/// Resultado precargado (desde el cronómetro o el WOD).
struct ResultDraft: Hashable {
  var type: ScoreType
  var timeSeconds: Int?
  var capped = false
  var rounds: Int?
  var reps: Int?
  var heart: HeartSummary?
}

/// Lo que se va a entrenar en una sesión de fuerza.
struct StrengthPlan: Hashable {
  struct Item: Hashable {
    var exerciseId: String
    var targetSets: Int?
    var targetReps: Int?
  }

  var name: String
  var items: [Item]
}

@MainActor
final class Router: ObservableObject {
  static let shared = Router()

  @Published var path: [Route] = []
}
