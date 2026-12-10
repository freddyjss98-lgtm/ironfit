import SwiftUI

@main
struct IronFitWatchApp: App {
  @StateObject private var model = AppModel()
  @StateObject private var workout = WorkoutManager()
  @StateObject private var router = Router()
  @Environment(\.scenePhase) private var scenePhase

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(model)
        .environmentObject(workout)
        .environmentObject(router)
        .tint(IronFit.accent)
        .onChange(of: scenePhase, initial: true) { _, phase in
          if phase == .active { Task { await model.refreshIfStale() } }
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
  @Published var path: [Route] = []
}
