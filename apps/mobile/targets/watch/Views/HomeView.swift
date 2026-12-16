import SwiftUI

struct HomeView: View {
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var router: Router
  @EnvironmentObject private var run: RunManager
  @EnvironmentObject private var cls: ClassManager
  @State private var checking = false
  @State private var message: String?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Text(ECDate.longToday())
          .font(.footnote)
          .foregroundStyle(IronFit.mute)

        if run.phase == .finished {
          unsavedRunCard
        }
        if cls.phase != .idle {
          classCard
        }
        if model.hasAccess {
          checkInCard
          wodCard
          trainSection
        } else {
          Card {
            Label("Membresía inactiva", systemImage: "lock.fill")
              .font(.headline)
              .foregroundStyle(IronFit.accent)
            Text("El WOD, el check-in y los cronómetros son para socios activos. Renueva desde la app del iPhone.")
              .font(.footnote)
          }
        }

        if model.pending > 0 {
          Label(
            model.pending == 1 ? "1 registro por enviar" : "\(model.pending) registros por enviar",
            systemImage: "icloud.slash"
          )
          .font(.caption2)
          .foregroundStyle(IronFit.mute)
        }
      }
    }
    .navigationTitle("Iron Fit")
    .alert(
      "Aviso",
      isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(message ?? "")
    }
  }

  // MARK: - Check-in

  @ViewBuilder private var checkInCard: some View {
    if model.checkedIn {
      Card(tint: IronFit.ok.opacity(0.2)) {
        Label(
          model.autoCheckedIn ? "¡Llegaste! Entrada registrada" : "Entrada de hoy registrada",
          systemImage: model.autoCheckedIn ? "mappin.circle.fill" : "checkmark.circle.fill"
        )
        .font(.footnote.weight(.semibold))
        .foregroundStyle(IronFit.ok)
      }
    } else {
      Button {
        Task { await checkIn() }
      } label: {
        HStack {
          if checking {
            ProgressView()
          } else {
            Image(systemName: "mappin.and.ellipse")
            Text("Llegué al gym")
              .font(.headline)
          }
        }
        .frame(maxWidth: .infinity)
      }
      .buttonStyle(.borderedProminent)
      .tint(IronFit.accent)
      .disabled(checking)
    }
  }

  private func checkIn() async {
    checking = true
    defer { checking = false }
    do {
      try await model.checkIn()
      Haptics.play(.success)
    } catch {
      Haptics.play(.failure)
      message = error.localizedDescription
    }
  }

  // MARK: - WOD

  private var wodCard: some View {
    Button {
      router.path.append(.wod)
    } label: {
      Card {
        Text("WOD DE HOY")
          .font(.caption2.weight(.bold))
          .foregroundStyle(IronFit.accent)
        if let main = model.wod?.main {
          if !main.title.isEmpty {
            Text(main.title)
              .font(.headline)
              .lineLimit(2)
          }
          if let first = main.lines.first {
            Text(first)
              .font(.footnote)
              .foregroundStyle(IronFit.mute)
              .lineLimit(2)
          }
        } else {
          Text("Hoy no hay planificación publicada.")
            .font(.footnote)
            .foregroundStyle(IronFit.mute)
        }
      }
    }
    .buttonStyle(.plain)
    .disabled(model.wod == nil)
  }

  // MARK: - Entrenar

  /// La app se cerró (o se salió del resumen) sin guardar la última carrera.
  private var unsavedRunCard: some View {
    Button {
      router.path.append(.run)
    } label: {
      Card(tint: IronFit.accent.opacity(0.25)) {
        Label("Carrera sin guardar", systemImage: run.sport.icon)
          .font(.footnote.weight(.semibold))
        Text("\(formatKm(run.track.distance)) km · Toca para guardarla")
          .font(.caption2)
          .foregroundStyle(IronFit.mute)
      }
    }
    .buttonStyle(.plain)
  }

  /// Clase en curso (o terminada sin guardar): vuelve a su pantalla.
  private var classCard: some View {
    Button {
      router.path.append(.classSession)
    } label: {
      Card(tint: IronFit.accent.opacity(0.25)) {
        Label(
          classLabel,
          systemImage: "stopwatch.fill"
        )
        .font(.footnote.weight(.semibold))
        if let track = cls.track, cls.phase != .finished {
          Text(shortSectionTitle(track.current.title))
            .font(.caption2)
            .foregroundStyle(IronFit.mute)
            .lineLimit(1)
        } else {
          Text("Toca para guardarla")
            .font(.caption2)
            .foregroundStyle(IronFit.mute)
        }
      }
    }
    .buttonStyle(.plain)
  }

  private var classLabel: String {
    switch cls.phase {
    case .finished: return "Clase sin guardar"
    case .paused: return "Clase en pausa"
    case .resting: return "Clase en descanso"
    default: return "Clase en curso"
    }
  }

  private var trainSection: some View {
    VStack(spacing: 6) {
      if cls.phase == .idle {
        Button {
          router.path.append(.classSession)
        } label: {
          Label("Empezar clase", systemImage: "stopwatch.fill")
            .font(.headline)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.borderedProminent)
        .tint(IronFit.accent)
      }
      trainButton("Correr", icon: "figure.run") { router.path.append(.run) }
      trainButton("Cronómetro WOD", icon: "timer") {
        router.path.append(.timers(WodText.timerHint(model.wod?.main).map { hint -> TimerPlan in
          var plan = TimerPlan.defaults(hint.kind)
          if hint.kind != .tabata { plan.minutes = hint.minutes }
          return plan
        }))
      }
      trainButton("Fuerza", icon: "dumbbell.fill") { router.path.append(.strength) }
      trainButton("Descanso", icon: "hourglass") { router.path.append(.rest) }
      if model.wod != nil {
        trainButton("Anotar resultado", icon: "square.and.pencil") {
          router.path.append(.result(ResultDraft(type: WodText.guessScore(model.wod?.main))))
        }
      }
    }
  }

  private func trainButton(_ title: String, icon: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Label(title, systemImage: icon)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}
