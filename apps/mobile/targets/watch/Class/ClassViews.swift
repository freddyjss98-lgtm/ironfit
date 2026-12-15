import SwiftUI

/// Un color por sección, en orden (igual que SECTION_COLORS en la app).
enum ClassColors {
  static let all: [Color] = [
    IronFit.accent,
    Color(red: 0.98, green: 0.75, blue: 0.14),
    Color(red: 0.20, green: 0.83, blue: 0.60),
    Color(red: 0.38, green: 0.65, blue: 0.98),
    Color(red: 0.65, green: 0.55, blue: 0.98),
    Color(red: 0.96, green: 0.45, blue: 0.71),
  ]

  static func of(_ i: Int) -> Color { all[((i % all.count) + all.count) % all.count] }
}

/// "B. Fase 1 · 6 Rondas" → "B. Fase 1".
func shortSectionTitle(_ title: String) -> String {
  let first = title.components(separatedBy: " · ").first ?? title
  return first.isEmpty ? "Clase" : first
}

/// La clase en curso: la sección, su tiempo y el botón grande de "Siguiente".
struct ClassView: View {
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var router: Router
  @EnvironmentObject private var workout: WorkoutManager
  @EnvironmentObject private var cls: ClassManager
  @State private var confirmEnd = false
  @State private var confirmDiscard = false

  var body: some View {
    Group {
      switch cls.phase {
      case .idle:
        ProgressView()
      case .running, .paused:
        if let track = cls.track { running(track) }
      case .finishing:
        VStack(spacing: 8) {
          ProgressView()
          Text("Guardando en Salud…").font(.footnote)
        }
      case .finished:
        ClassSummaryView()
      }
    }
    .navigationBarBackButtonHidden(cls.phase == .finishing || cls.phase == .finished)
    .task {
      // Se tocó "Empezar clase": arranca al abrir la pantalla.
      if cls.phase == .idle { cls.start(titles: ClassManager.titles(model.wod)) }
    }
  }

  private func running(_ track: ClassTrack) -> some View {
    TimelineView(.periodic(from: .now, by: 1)) { context in
      let now = context.date
      ScrollView {
        VStack(spacing: 4) {
          HStack {
            Text("\(track.index + 1)/\(track.splits.count)")
              .font(.caption2.weight(.bold))
              .foregroundStyle(IronFit.mute)
            Spacer()
            if workout.running && workout.heartRate > 0 {
              Label("\(workout.heartRate)", systemImage: "heart.fill")
                .font(.caption)
                .foregroundStyle(.red)
            }
          }
          Text(shortSectionTitle(track.current.title).uppercased())
            .font(.headline)
            .foregroundStyle(ClassColors.of(track.index))
            .lineLimit(2)
            .multilineTextAlignment(.center)
          Text(formatClock(Int(track.seconds(of: track.index, at: now))))
            .font(.system(size: 42, weight: .heavy, design: .rounded))
            .monospacedDigit()
            .minimumScaleFactor(0.5)
            .lineLimit(1)
            .foregroundStyle(cls.phase == .paused ? IronFit.mute : .white)
          Text(cls.phase == .paused ? "EN PAUSA" : "Clase \(formatClock(Int(track.elapsed(at: now))))")
            .font(.footnote)
            .foregroundStyle(cls.phase == .paused ? IronFit.accent : IronFit.mute)
            .monospacedDigit()

          Button {
            if track.nextTitle != nil {
              cls.next()
            } else {
              Task { await cls.finish() }
            }
          } label: {
            Text(track.nextTitle.map { "Siguiente: \(shortSectionTitle($0))" } ?? "Terminar clase")
              .font(.headline)
              .lineLimit(2)
              .frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .tint(ClassColors.of(track.nextTitle == nil ? track.index : track.index + 1))
          .padding(.top, 4)

          HStack(spacing: 6) {
            Button {
              cls.phase == .paused ? cls.resume() : cls.pause()
            } label: {
              Image(systemName: cls.phase == .paused ? "play.fill" : "pause.fill")
            }
            if let plan = timerPlan(track.current.title) {
              Button {
                router.path.append(.timer(plan))
              } label: {
                Image(systemName: "timer")
              }
            }
          }

          if track.nextTitle != nil {
            Button("Terminar clase") { confirmEnd = true }
              .font(.footnote)
          }
          Button("Descartar", role: .destructive) { confirmDiscard = true }
            .font(.footnote)
        }
      }
    }
    .confirmationDialog("¿Terminar la clase?", isPresented: $confirmEnd) {
      Button("Terminar") { Task { await cls.finish() } }
      Button("Seguir", role: .cancel) {}
    } message: {
      Text("Las secciones que faltan no se cuentan.")
    }
    .confirmationDialog("¿Descartar la clase?", isPresented: $confirmDiscard) {
      Button("Descartar", role: .destructive) {
        cls.reset()
        router.path.removeAll()
      }
      Button("Seguir", role: .cancel) {}
    } message: {
      Text("Se borran los tiempos de esta clase.")
    }
  }

  /// Cronómetro sugerido para la sección (AMRAP 12', For Time…).
  private func timerPlan(_ title: String) -> TimerPlan? {
    guard let section = model.wod?.sections.first(where: { $0.title == title }),
      let hint = WodText.timerHint(section)
    else { return nil }
    var plan = TimerPlan.defaults(hint.kind)
    if hint.kind != .tabata { plan.minutes = hint.minutes }
    return plan
  }
}

/// Al terminar: tiempos de cada sección, pulso y calorías. Se guarda solo.
struct ClassSummaryView: View {
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var router: Router
  @EnvironmentObject private var cls: ClassManager
  @State private var saving = false
  @State private var message: String?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        if let payload = cls.payload {
          Text("¡Clase terminada!")
            .font(.headline)
            .foregroundStyle(IronFit.accent)
          HStack(spacing: 8) {
            Text(formatClock(payload.seconds)).font(.title3.weight(.bold)).monospacedDigit()
            if let avg = payload.heart?.avgHR {
              Label("\(avg)", systemImage: "heart.fill").foregroundStyle(.red).font(.footnote)
            }
            if let kcal = payload.heart?.kcal {
              Text("\(kcal) kcal").font(.footnote).foregroundStyle(IronFit.mute)
            }
          }
          ForEach(Array(payload.splits.enumerated()), id: \.offset) { i, split in
            HStack(spacing: 6) {
              Circle().fill(ClassColors.of(i)).frame(width: 8, height: 8)
              Text(shortSectionTitle(split.title))
                .font(.footnote)
                .lineLimit(1)
              Spacer(minLength: 2)
              if let avg = split.avgHR {
                Text("♥\(avg)").font(.caption2).foregroundStyle(.red)
              }
              Text(formatClock(split.seconds))
                .font(.footnote.weight(.semibold))
                .monospacedDigit()
            }
          }
          status
          if model.wod != nil {
            Button {
              let main = model.wod?.main
              let split = payload.splits.first { $0.title == main?.title }
              router.path.append(.result(ResultDraft(type: WodText.guessScore(main), heart: split?.heart)))
            } label: {
              Label("Anotar resultado", systemImage: "square.and.pencil")
                .frame(maxWidth: .infinity)
            }
          }
          Button {
            cls.reset()
            router.path.removeAll()
          } label: {
            Text("Listo").frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .tint(IronFit.accent)
          .disabled(saving)
        }
      }
    }
    .navigationTitle("Mi clase")
    .task { await save() }
    .alert(
      "No se pudo guardar",
      isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(message ?? "")
    }
  }

  @ViewBuilder private var status: some View {
    if saving {
      HStack(spacing: 6) {
        ProgressView().frame(width: 16, height: 16)
        Text("Guardando…").font(.caption2)
      }
    } else if let outcome = cls.saveOutcome {
      Label(
        outcome == .sent ? "Guardada. Mírala en tu iPhone." : "Sin internet: se envía sola después.",
        systemImage: outcome == .sent ? "checkmark.circle.fill" : "icloud.and.arrow.up"
      )
      .font(.caption2)
      .foregroundStyle(outcome == .sent ? IronFit.ok : IronFit.accent)
    } else {
      Button("Reintentar guardar") { Task { await save() } }
        .font(.footnote)
    }
  }

  private func save() async {
    guard cls.saveOutcome == nil, !saving, let payload = cls.payload else { return }
    saving = true
    defer { saving = false }
    do {
      cls.markSaved(try await model.saveClass(payload))
    } catch {
      message = error.localizedDescription
    }
  }
}
