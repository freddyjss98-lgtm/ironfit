import SwiftUI

/// Correr con el reloj: elegir deporte → 3, 2, 1 → datos / mapa / controles →
/// resumen. Todo en una pantalla: lo que se ve depende de cómo va la carrera.
struct RunScreen: View {
  @EnvironmentObject private var run: RunManager

  var body: some View {
    Group {
      switch run.phase {
      case .idle: RunSetupView()
      case .countdown: RunCountdownView()
      case .running, .paused: RunLiveView()
      case .finishing: ProgressView("Guardando…")
      case .finished: RunSummaryView()
      }
    }
    .navigationBarBackButtonHidden(run.isActive)
  }
}

/// Señal del GPS con color: verde buena, naranja regular, gris buscando.
struct GpsSignal: View {
  let accuracy: Double?

  var body: some View {
    Label(text, systemImage: accuracy == nil ? "location.slash" : "location.fill")
      .font(.caption2)
      .foregroundStyle(color)
  }

  private var good: Bool { (accuracy ?? .infinity) <= 20 }

  private var text: String {
    if accuracy == nil { return "Buscando GPS…" }
    return good ? "GPS listo" : "GPS débil"
  }

  private var color: Color {
    if accuracy == nil { return IronFit.mute }
    return good ? IronFit.ok : .orange
  }
}

// MARK: - Elegir

private struct RunSetupView: View {
  @EnvironmentObject private var run: RunManager
  @EnvironmentObject private var workout: WorkoutManager

  var body: some View {
    List {
      Section {
        ForEach(RunSport.choices) { sport in
          Button {
            run.start(sport)
          } label: {
            Label(sport.label, systemImage: sport.icon)
              .font(.headline)
          }
          .disabled(run.denied || workout.running)
        }
      } header: {
        if !run.denied { GpsSignal(accuracy: run.accuracy) }
      } footer: {
        if run.denied {
          Text("Iron Fit necesita tu ubicación. Actívala en el reloj: Ajustes › Privacidad › Localización › Iron Fit.")
        } else {
          Text("No necesitas llevar el iPhone.")
        }
      }
    }
    .navigationTitle("Correr")
    .task { await run.prepare() }
    .onDisappear { run.leave() }
  }
}

private struct RunCountdownView: View {
  @EnvironmentObject private var run: RunManager

  var body: some View {
    VStack {
      Label(run.sport.label, systemImage: run.sport.icon)
        .font(.footnote)
        .foregroundStyle(IronFit.mute)
      Text("\(run.countdown)")
        .font(.system(size: 80, weight: .heavy, design: .rounded))
        .foregroundStyle(IronFit.accent)
      Button("Cancelar", role: .destructive) { run.reset() }
    }
  }
}

// MARK: - Corriendo

private struct RunLiveView: View {
  @EnvironmentObject private var run: RunManager
  @State private var page = 0

  var body: some View {
    TabView(selection: $page) {
      RunDataPage().tag(0)
      Group {
        // El mapa solo trabaja mientras se ve (batería).
        if page == 1 { RunMapPage() } else { Color.clear }
      }
      .tag(1)
      RunControlsPage(page: $page).tag(2)
    }
    .tabViewStyle(.verticalPage)
  }
}

private struct RunDataPage: View {
  @EnvironmentObject private var run: RunManager
  @EnvironmentObject private var workout: WorkoutManager

  var body: some View {
    TimelineView(.periodic(from: .now, by: 1)) { context in
      VStack(alignment: .leading, spacing: 0) {
        header
        Text(formatClock(Int(run.elapsed(at: context.date))))
          .font(.system(size: 36, weight: .bold, design: .rounded))
          .foregroundStyle(run.phase == .paused ? IronFit.mute : IronFit.accent)
        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(formatKm(run.track.distance))
            .font(.system(size: 36, weight: .bold, design: .rounded))
          Text("km").font(.footnote).foregroundStyle(IronFit.mute)
        }
        HStack(alignment: .firstTextBaseline) {
          metric(formatPace(run.pace(at: context.date), sport: run.sport), run.sport == .bike ? "km/h" : "/km")
          Spacer()
          HStack(spacing: 3) {
            Image(systemName: "heart.fill").font(.caption).foregroundStyle(.red)
            Text(workout.heartRate > 0 ? "\(workout.heartRate)" : "—")
              .font(.system(size: 26, weight: .semibold, design: .rounded))
          }
        }
      }
      .monospacedDigit()
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  @ViewBuilder private var header: some View {
    if let km = run.kmBanner {
      Text("Km \(km.km) · \(formatClock(km.seconds))")
        .font(.headline)
        .foregroundStyle(IronFit.ok)
    } else if run.phase == .paused {
      Text("EN PAUSA").font(.caption.weight(.bold)).foregroundStyle(.yellow)
    } else if run.track.points.isEmpty {
      GpsSignal(accuracy: run.accuracy)
    } else {
      Label(run.sport.label, systemImage: run.sport.icon)
        .font(.caption)
        .foregroundStyle(IronFit.mute)
    }
  }

  private func metric(_ value: String, _ unit: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 2) {
      Text(value).font(.system(size: 26, weight: .semibold, design: .rounded))
      Text(unit).font(.caption2).foregroundStyle(IronFit.mute)
    }
  }
}

private struct RunControlsPage: View {
  @Binding var page: Int
  @EnvironmentObject private var run: RunManager
  @State private var confirmDiscard = false

  var body: some View {
    VStack(spacing: 8) {
      if run.phase == .paused {
        Button {
          run.resume()
          page = 0
        } label: {
          Label("Reanudar", systemImage: "play.fill").frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .tint(IronFit.ok)
        Button("Terminar") { Task { await run.finish() } }
        Button("Descartar", role: .destructive) { confirmDiscard = true }
      } else {
        Button {
          run.pause()
        } label: {
          Label("Pausar", systemImage: "pause.fill").frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .tint(IronFit.accent)
        Button("Terminar") { Task { await run.finish() } }
      }
    }
    .confirmationDialog("Se borra lo que llevas corrido.", isPresented: $confirmDiscard, titleVisibility: .visible) {
      Button("Descartar", role: .destructive) { run.reset() }
      Button("No", role: .cancel) {}
    }
  }
}

// MARK: - Resumen

private struct RunSummaryView: View {
  @EnvironmentObject private var run: RunManager
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var router: Router
  @State private var saving = false
  @State private var confirmDiscard = false
  @State private var message: String?
  @State private var saved: AppModel.RunSaved?

  var body: some View {
    Group {
      if let saved {
        done(saved)
      } else {
        summary
      }
    }
    .navigationTitle("Resumen")
    .alert(
      "No se pudo guardar",
      isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(message ?? "")
    }
    .confirmationDialog("Se borra la carrera. No se puede deshacer.", isPresented: $confirmDiscard, titleVisibility: .visible) {
      Button("Descartar", role: .destructive) {
        run.reset()
        router.path.removeAll()
      }
      Button("No", role: .cancel) {}
    }
  }

  private var summary: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Label(run.sport.label, systemImage: run.sport.icon)
          .font(.footnote)
          .foregroundStyle(IronFit.accent)
        HStack(alignment: .firstTextBaseline, spacing: 4) {
          Text(formatKm(run.track.distance))
            .font(.system(size: 40, weight: .heavy, design: .rounded))
          Text("km").foregroundStyle(IronFit.mute)
        }
        row("Tiempo", formatClock(Int(run.elapsed().rounded())))
        row(
          run.sport == .bike ? "Velocidad" : "Ritmo",
          formatPace(run.averagePace(), sport: run.sport) + (run.sport == .bike ? " km/h" : " /km"))
        if run.track.elevation >= 1 { row("Desnivel", "\(Int(run.track.elevation.rounded())) m") }
        if let avg = run.heart?.avgHR { row("Pulso", run.heart?.maxHR.map { "\(avg) · máx \($0)" } ?? "\(avg)") }
        if let kcal = run.heart?.kcal { row("Calorías", "\(kcal)") }

        if !run.track.splits.isEmpty {
          Text("POR KILÓMETRO")
            .font(.caption2.weight(.bold))
            .foregroundStyle(IronFit.accent)
            .padding(.top, 4)
          ForEach(Array(run.track.splits.enumerated()), id: \.offset) { i, seconds in
            row("Km \(i + 1)", formatClock(seconds))
          }
        }

        Button {
          Task { await save() }
        } label: {
          HStack {
            if saving { ProgressView() } else { Text("Guardar").font(.headline) }
          }
          .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .tint(IronFit.accent)
        .disabled(saving)
        .padding(.top, 4)
        Button("Descartar", role: .destructive) { confirmDiscard = true }
          .disabled(saving)
      }
      .monospacedDigit()
    }
  }

  private func row(_ label: String, _ value: String) -> some View {
    HStack {
      Text(label).foregroundStyle(IronFit.mute)
      Spacer()
      Text(value)
    }
    .font(.footnote)
  }

  private func done(_ saved: AppModel.RunSaved) -> some View {
    ScrollView {
      VStack(spacing: 10) {
        Image(systemName: saved.outcome == .sent ? "checkmark.circle.fill" : "icloud.and.arrow.up")
          .font(.largeTitle)
          .foregroundStyle(saved.outcome == .sent ? IronFit.ok : IronFit.accent)
        Text(saved.outcome == .sent ? "¡Guardada! La ves en Deportes, en la app." : "Sin internet: se enviará sola cuando vuelva la conexión.")
          .font(.footnote)
          .multilineTextAlignment(.center)
        ForEach(saved.challenges, id: \.self) { title in
          Label("Reto cumplido: \(title)", systemImage: "trophy.fill")
            .font(.footnote)
            .foregroundStyle(.yellow)
        }
        Button("Listo") {
          run.reset()
          router.path.removeAll()
        }
      }
    }
    .navigationBarBackButtonHidden(true)
  }

  private func save() async {
    saving = true
    defer { saving = false }
    do {
      saved = try await model.saveRun(run.payload())
      // Ya está en la base o en la cola: no hay que volver a ofrecerla.
      RunDraft.clear()
      Haptics.play(.success)
    } catch {
      Haptics.play(.failure)
      message = error.localizedDescription
    }
  }
}
