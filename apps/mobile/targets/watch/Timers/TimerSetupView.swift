import SwiftUI

/// Elegir formato y duración antes de empezar.
struct TimerSetupView: View {
  @EnvironmentObject private var router: Router
  @State private var plan: TimerPlan

  init(initial: TimerPlan?) {
    _plan = State(initialValue: initial ?? TimerPlan.defaults(.amrap))
  }

  var body: some View {
    List {
      Section("Formato") {
        ForEach(TimerKind.allCases) { kind in
          Button {
            plan = TimerPlan.defaults(kind)
          } label: {
            HStack {
              VStack(alignment: .leading) {
                Text(kind.title).font(.headline)
                Text(kind.hint).font(.caption2).foregroundStyle(IronFit.mute)
              }
              Spacer()
              if plan.kind == kind {
                Image(systemName: "checkmark").foregroundStyle(IronFit.accent)
              }
            }
          }
        }
      }

      Section("Duración") {
        switch plan.kind {
        case .amrap, .emom:
          Stepper(value: $plan.minutes, in: 1...90) {
            Text("\(plan.minutes) min")
          }
          if plan.kind == .emom {
            Stepper(value: $plan.intervalSeconds, in: 15...300, step: 15) {
              Text("Cada \(formatClock(plan.intervalSeconds))")
            }
          }
        case .forTime:
          Stepper(value: $plan.minutes, in: 0...90) {
            Text(plan.minutes == 0 ? "Sin tope" : "Tope \(plan.minutes) min")
          }
        case .tabata:
          Stepper(value: $plan.rounds, in: 1...30) {
            Text("\(plan.rounds) rondas")
          }
          Stepper(value: $plan.workSeconds, in: 5...120, step: 5) {
            Text("Trabajo \(plan.workSeconds)\"")
          }
          Stepper(value: $plan.restSeconds, in: 5...120, step: 5) {
            Text("Descanso \(plan.restSeconds)\"")
          }
        }
      }

      Button {
        router.path.append(.timer(plan))
      } label: {
        Label("Empezar", systemImage: "play.fill")
          .frame(maxWidth: .infinity)
      }
      .listRowBackground(Color.clear)
      .buttonStyle(.borderedProminent)
      .tint(IronFit.accent)
    }
    .navigationTitle("Cronómetro")
  }
}
