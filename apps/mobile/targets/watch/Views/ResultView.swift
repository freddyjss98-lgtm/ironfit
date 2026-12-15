import SwiftUI

/// Anotar el resultado del WOD de hoy (uno por día: si ya había, se corrige).
struct ResultView: View {
  let draft: ResultDraft
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var router: Router

  @State private var type: ScoreType
  @State private var minutes: Int
  @State private var seconds: Int
  @State private var capped: Bool
  @State private var rounds: Int
  @State private var reps: Int
  @State private var load: Double
  @State private var rx = true
  @State private var saving = false
  @State private var message: String?
  @State private var outcome: AppModel.SaveOutcome?

  private static let loadOptions: [Double] = Array(stride(from: 0.0, through: 300.0, by: 0.5))

  init(draft: ResultDraft) {
    self.draft = draft
    let time = draft.timeSeconds ?? 0
    _type = State(initialValue: draft.type)
    _minutes = State(initialValue: time / 60)
    _seconds = State(initialValue: time % 60)
    _capped = State(initialValue: draft.capped)
    _rounds = State(initialValue: draft.rounds ?? 0)
    _reps = State(initialValue: draft.reps ?? 0)
    _load = State(initialValue: 0)
  }

  var body: some View {
    Group {
      if let outcome {
        doneView(outcome)
      } else {
        form
      }
    }
    .navigationTitle("Resultado")
    .alert(
      "No se pudo guardar",
      isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(message ?? "")
    }
  }

  private var form: some View {
    List {
      Picker("Formato", selection: $type) {
        ForEach(ScoreType.allCases) { t in
          Text(t.label).tag(t)
        }
      }

      switch type {
      case .time:
        Toggle("Llegué al tope", isOn: $capped)
        if capped {
          wheel("Reps hechas", value: $reps, range: 0...999)
        } else {
          HStack(spacing: 2) {
            wheel("Min", value: $minutes, range: 0...180)
            Text(":").font(.title3)
            wheel("Seg", value: $seconds, range: 0...59)
          }
        }
      case .rounds:
        HStack(spacing: 2) {
          wheel("Rondas", value: $rounds, range: 0...200)
          Text("+").font(.title3)
          wheel("Reps", value: $reps, range: 0...500)
        }
      case .load:
        Picker("Kilos", selection: $load) {
          ForEach(Self.loadOptions, id: \.self) { kg in
            Text("\(formatKg(kg)) kg").tag(kg)
          }
        }
        .pickerStyle(.wheel)
        .frame(height: 70)
      case .reps:
        wheel("Reps", value: $reps, range: 0...999)
      }

      Toggle("Rx", isOn: $rx)

      if let heart = draft.heart {
        heartRow(heart)
      }

      Button {
        Task { await save() }
      } label: {
        HStack {
          if saving { ProgressView() } else { Text("Guardar").font(.headline) }
        }
        .frame(maxWidth: .infinity)
      }
      .listRowBackground(Color.clear)
      .buttonStyle(.borderedProminent)
      .tint(IronFit.accent)
      .disabled(saving)
    }
  }

  private func wheel(_ label: String, value: Binding<Int>, range: ClosedRange<Int>) -> some View {
    Picker(label, selection: value) {
      ForEach(Array(range), id: \.self) { n in
        Text("\(n)").tag(n)
      }
    }
    .pickerStyle(.wheel)
    .frame(height: 70)
  }

  private func heartRow(_ heart: HeartSummary) -> some View {
    HStack(spacing: 10) {
      if let avg = heart.avgHR {
        Label("\(avg)", systemImage: "heart.fill").foregroundStyle(.red)
      }
      if let max = heart.maxHR {
        Text("máx \(max)").foregroundStyle(IronFit.mute)
      }
      if let kcal = heart.kcal {
        Text("\(kcal) kcal").foregroundStyle(IronFit.mute)
      }
    }
    .font(.caption)
  }

  private func doneView(_ outcome: AppModel.SaveOutcome) -> some View {
    VStack(spacing: 10) {
      Image(systemName: outcome == .sent ? "checkmark.circle.fill" : "icloud.and.arrow.up")
        .font(.largeTitle)
        .foregroundStyle(outcome == .sent ? IronFit.ok : IronFit.accent)
      Text(outcome == .sent ? "¡Resultado guardado!" : "Sin internet: se enviará solo cuando vuelva la conexión.")
        .font(.footnote)
        .multilineTextAlignment(.center)
      Button("Listo") {
        // Si viene de una clase, vuelve a la clase (en curso o su resumen).
        if let i = router.path.firstIndex(of: .classSession) {
          router.path = Array(router.path.prefix(i + 1))
        } else {
          router.path.removeAll()
        }
      }
    }
  }

  private func buildScore() -> WodScore? {
    switch type {
    case .time:
      if capped { return WodScore(type: .time, capped: true, reps: reps, rx: rx) }
      let total = minutes * 60 + seconds
      return total > 0 ? WodScore(type: .time, timeSeconds: total, rx: rx) : nil
    case .rounds:
      return WodScore(type: .rounds, rounds: rounds, reps: reps > 0 ? reps : nil, rx: rx)
    case .load:
      return load > 0 ? WodScore(type: .load, loadKg: load, rx: rx) : nil
    case .reps:
      return WodScore(type: .reps, reps: reps, rx: rx)
    }
  }

  private func save() async {
    guard let score = buildScore() else {
      message = "Completa el resultado."
      return
    }
    saving = true
    defer { saving = false }
    do {
      outcome = try await model.saveWod(score: score, heart: draft.heart)
      Haptics.play(.success)
    } catch {
      Haptics.play(.failure)
      message = error.localizedDescription
    }
  }
}
