import SwiftUI

/// El cronómetro en marcha. Arranca una sesión de entrenamiento (pulso +
/// vibraciones con la muñeca abajo) y al terminar pasa a anotar el resultado.
struct TimerRunView: View {
  let plan: TimerPlan
  @StateObject private var run: TimerRun
  @EnvironmentObject private var workout: WorkoutManager
  @EnvironmentObject private var router: Router
  @State private var started = false
  @State private var leaving = false

  init(plan: TimerPlan) {
    self.plan = plan
    _run = StateObject(wrappedValue: TimerRun(plan: plan))
  }

  var body: some View {
    VStack(spacing: 2) {
      HStack {
        Text(plan.kind.title)
          .font(.caption.weight(.bold))
          .foregroundStyle(IronFit.accent)
        Spacer()
        if workout.running && workout.heartRate > 0 {
          Label("\(workout.heartRate)", systemImage: "heart.fill")
            .font(.caption)
            .foregroundStyle(.red)
        }
      }
      Text(run.display)
        .font(.system(size: 46, weight: .heavy, design: .rounded))
        .monospacedDigit()
        .minimumScaleFactor(0.5)
        .lineLimit(1)
        .foregroundStyle(run.phase == .countdown ? IronFit.accent : (run.isResting ? IronFit.mute : Color.white))
      Text(run.detail)
        .font(.footnote)
        .foregroundStyle(IronFit.mute)
      Spacer(minLength: 2)
      controls
    }
    .navigationBarBackButtonHidden(true)
    .task {
      guard !started else { return }
      started = true
      // Dentro de una clase, la sesión de la clase ya está midiendo.
      if !ClassManager.shared.isActive { await workout.start(.wod) }
      run.start()
    }
    .onChange(of: run.phase) { _, phase in
      if phase == .finished { Task { await finished() } }
    }
  }

  @ViewBuilder private var controls: some View {
    switch run.phase {
    case .countdown:
      Button("Cancelar", role: .destructive) { cancel() }
    case .running:
      HStack(spacing: 6) {
        Button {
          run.pause()
        } label: {
          Image(systemName: "pause.fill")
        }
        .frame(width: 50)
        mainAction
      }
    case .paused:
      HStack(spacing: 6) {
        Button {
          run.resume()
        } label: {
          Image(systemName: "play.fill")
        }
        Button("Terminar") { run.finish() }
        Button(role: .destructive) {
          cancel()
        } label: {
          Image(systemName: "xmark")
        }
      }
    case .finished:
      ProgressView()
    }
  }

  @ViewBuilder private var mainAction: some View {
    switch plan.kind {
    case .amrap:
      Button {
        run.addRound()
      } label: {
        Text("+1 ronda").font(.headline).frame(maxWidth: .infinity)
      }
      .buttonStyle(.borderedProminent)
      .tint(IronFit.accent)
    case .forTime:
      Button {
        run.finish()
      } label: {
        Text("Terminé").font(.headline).frame(maxWidth: .infinity)
      }
      .buttonStyle(.borderedProminent)
      .tint(IronFit.accent)
    case .emom, .tabata:
      Button("Terminar") { run.finish() }
    }
  }

  private func cancel() {
    run.cancel()
    if !ClassManager.shared.isActive { workout.discard() }
    if !router.path.isEmpty { router.path.removeLast() }
  }

  private func finished() async {
    guard !leaving else { return }
    leaving = true
    // En una clase no se cierra la sesión: el pulso es el de la sección actual.
    let heart = ClassManager.shared.isActive ? ClassManager.shared.currentHeart() : await workout.finish()
    var draft: ResultDraft
    switch plan.kind {
    case .amrap:
      draft = ResultDraft(type: .rounds, rounds: run.rounds)
    case .forTime:
      draft = ResultDraft(type: .time, timeSeconds: run.capped ? nil : run.elapsed, capped: run.capped)
    case .emom, .tabata:
      draft = ResultDraft(type: .reps)
    }
    draft.heart = heart
    // El resultado reemplaza al cronómetro (atrás vuelve al WOD, no al reloj).
    if !router.path.isEmpty { router.path.removeLast() }
    router.path.append(.result(draft))
  }
}
