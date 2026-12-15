import SwiftUI

/// Elegir qué entrenar: una rutina guardada o ejercicios sueltos.
struct StrengthStartView: View {
  @EnvironmentObject private var model: AppModel
  @State private var error: String?

  var body: some View {
    Group {
      if let data = model.strength {
        List {
          if !data.routines.isEmpty {
            Section("Mis rutinas") {
              ForEach(data.routines) { routine in
                NavigationLink(value: Route.strengthSession(plan(for: routine))) {
                  VStack(alignment: .leading) {
                    Text(routine.name).font(.headline)
                    Text(routine.routine_exercises.count == 1 ? "1 ejercicio" : "\(routine.routine_exercises.count) ejercicios")
                      .font(.caption2)
                      .foregroundStyle(IronFit.mute)
                  }
                }
              }
            }
          }
          Section {
            NavigationLink(value: Route.strengthSession(StrengthPlan(name: "Fuerza", items: []))) {
              Label("Ejercicios sueltos", systemImage: "plus.circle")
            }
          }
        }
      } else if let error {
        MessageView(icon: "wifi.exclamationmark", text: error, retry: { await load() })
      } else {
        ProgressView()
      }
    }
    .navigationTitle("Fuerza")
    .task {
      if model.strength == nil { await load() }
    }
  }

  private func plan(for routine: Routine) -> StrengthPlan {
    StrengthPlan(
      name: routine.name,
      items: routine.ordered.map {
        StrengthPlan.Item(exerciseId: $0.exercise_id, targetSets: $0.target_sets, targetReps: $0.target_reps)
      })
  }

  private func load() async {
    error = nil
    do {
      try await model.loadStrength()
    } catch {
      self.error = error.localizedDescription
    }
  }
}

/// La sesión: peso y reps con la corona, "Guardar serie" arranca el descanso.
struct StrengthSessionView: View {
  let plan: StrengthPlan
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var workout: WorkoutManager
  @EnvironmentObject private var router: Router
  @StateObject private var rest = RestTimer()

  @State private var items: [StrengthPlan.Item]
  @State private var index = 0
  @State private var logged: [LoggedSet] = []
  @State private var weight: Double = 20
  @State private var reps: Double = 10
  @State private var restSeconds = 90
  @State private var picking = false
  @State private var confirmFinish = false
  @State private var saving = false
  @State private var message: String?
  @State private var outcome: AppModel.SaveOutcome?
  @State private var started = false
  @FocusState private var focus: Field?

  private enum Field: Hashable {
    case weight, reps
  }

  init(plan: StrengthPlan) {
    self.plan = plan
    _items = State(initialValue: plan.items)
  }

  private var current: StrengthPlan.Item? { items.indices.contains(index) ? items[index] : nil }

  private func name(_ id: String) -> String { model.strength?.exercise(id)?.name ?? "Ejercicio" }

  private func doneCount(_ id: String) -> Int { logged.filter { $0.exerciseId == id }.count }

  var body: some View {
    Group {
      if let outcome {
        doneView(outcome)
      } else if current == nil {
        emptyView
      } else {
        sessionView
      }
    }
    .navigationTitle(plan.name)
    .navigationBarBackButtonHidden(!logged.isEmpty && outcome == nil)
    .sheet(isPresented: $picking) {
      ExercisePickerView { id in
        items.append(StrengthPlan.Item(exerciseId: id))
        index = items.count - 1
        prefill()
      }
      .environmentObject(model)
    }
    .confirmationDialog("¿Terminar la sesión?", isPresented: $confirmFinish) {
      Button("Guardar") { Task { await finish() } }
      Button("Descartar", role: .destructive) { discard() }
      Button("Seguir entrenando", role: .cancel) {}
    }
    .alert(
      "No se pudo guardar",
      isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(message ?? "")
    }
    .task {
      guard !started else { return }
      started = true
      if model.strength == nil { try? await model.loadStrength() }
      prefill()
      // Dentro de una clase, el pulso ya lo mide la sesión de la clase.
      if !ClassManager.shared.isActive { await workout.start(.strength) }
    }
  }

  // MARK: - Vistas

  private var emptyView: some View {
    VStack(spacing: 8) {
      Text("Agrega el primer ejercicio.")
        .font(.footnote)
      Button {
        picking = true
      } label: {
        Label("Agregar ejercicio", systemImage: "plus")
      }
      .buttonStyle(.borderedProminent)
      .tint(IronFit.accent)
      Button("Cancelar") { discard() }
    }
  }

  private var sessionView: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        if let item = current {
          header(item)
        }

        if rest.active {
          restBar
        }

        valueRow(label: "kg", text: formatKg(weight), field: .weight, value: $weight, range: 0...500, step: 2.5)
        valueRow(label: "reps", text: "\(Int(reps))", field: .reps, value: $reps, range: 1...100, step: 1)

        Button {
          logSet()
        } label: {
          Label("Guardar serie", systemImage: "checkmark")
            .font(.headline)
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .tint(IronFit.accent)

        HStack(spacing: 6) {
          Button {
            move(-1)
          } label: {
            Image(systemName: "chevron.left")
          }
          .disabled(index == 0)
          Button {
            if index < items.count - 1 { move(1) } else { picking = true }
          } label: {
            Image(systemName: index < items.count - 1 ? "chevron.right" : "plus")
          }
        }

        Stepper(value: $restSeconds, in: 30...300, step: 15) {
          Text("Descanso \(formatClock(restSeconds))").font(.caption)
        }

        if workout.running && workout.heartRate > 0 {
          Label("\(workout.heartRate) lpm · \(workout.kcal) kcal", systemImage: "heart.fill")
            .font(.caption2)
            .foregroundStyle(.red)
        }

        Button("Terminar sesión") {
          if logged.isEmpty { discard() } else { confirmFinish = true }
        }
        .padding(.top, 4)
      }
    }
  }

  private func header(_ item: StrengthPlan.Item) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Text(name(item.exerciseId))
        .font(.headline)
        .foregroundStyle(IronFit.accent)
        .lineLimit(2)
      let done = doneCount(item.exerciseId)
      Text(targetText(item, done: done))
        .font(.caption2)
        .foregroundStyle(IronFit.mute)
      if let last = model.strength?.lastSets[item.exerciseId], !last.isEmpty {
        Text("Última vez: " + last.prefix(4).map { "\(formatKg($0.weight_kg))×\($0.reps)" }.joined(separator: " "))
          .font(.caption2)
          .foregroundStyle(IronFit.mute)
          .lineLimit(2)
      }
    }
  }

  private func targetText(_ item: StrengthPlan.Item, done: Int) -> String {
    var text = "Serie \(done + 1)"
    if let sets = item.targetSets {
      text += " de \(sets)"
      if let r = item.targetReps { text += " · \(r) reps" }
    }
    return text
  }

  private var restBar: some View {
    HStack {
      Image(systemName: "hourglass")
      Text(formatClock(rest.left))
        .font(.headline)
        .monospacedDigit()
      Spacer()
      Button("+30") { rest.add(30) }
        .font(.caption)
        .frame(width: 44)
      Button {
        rest.stop()
      } label: {
        Image(systemName: "forward.end.fill")
      }
      .frame(width: 36)
    }
    .padding(6)
    .background(IronFit.card, in: RoundedRectangle(cornerRadius: 10))
  }

  private func valueRow(label: String, text: String, field: Field, value: Binding<Double>, range: ClosedRange<Double>, step: Double)
    -> some View
  {
    HStack(spacing: 4) {
      Button {
        value.wrappedValue = max(range.lowerBound, value.wrappedValue - step)
      } label: {
        Image(systemName: "minus")
      }
      .frame(width: 34)
      VStack(spacing: 0) {
        Text(text)
          .font(.system(size: 26, weight: .heavy, design: .rounded))
          .monospacedDigit()
        Text(label)
          .font(.caption2)
          .foregroundStyle(IronFit.mute)
      }
      .frame(maxWidth: .infinity)
      .padding(.vertical, 2)
      .background(
        RoundedRectangle(cornerRadius: 8)
          .stroke(focus == field ? IronFit.accent : Color.clear, lineWidth: 2)
      )
      .focusable(true)
      .focused($focus, equals: field)
      .digitalCrownRotation(
        value, from: range.lowerBound, through: range.upperBound, by: step, sensitivity: .low,
        isContinuous: false, isHapticFeedbackEnabled: true)
      .onTapGesture { focus = field }
      Button {
        value.wrappedValue = min(range.upperBound, value.wrappedValue + step)
      } label: {
        Image(systemName: "plus")
      }
      .frame(width: 34)
    }
  }

  private func doneView(_ outcome: AppModel.SaveOutcome) -> some View {
    VStack(spacing: 10) {
      Image(systemName: outcome == .sent ? "checkmark.circle.fill" : "icloud.and.arrow.up")
        .font(.largeTitle)
        .foregroundStyle(outcome == .sent ? IronFit.ok : IronFit.accent)
      Text(
        outcome == .sent
          ? "Sesión guardada: \(logged.count) series."
          : "Sin internet: la sesión se enviará sola cuando vuelva la conexión."
      )
      .font(.footnote)
      .multilineTextAlignment(.center)
      Button("Listo") { router.path.removeAll() }
    }
  }

  // MARK: - Acciones

  /// Precarga peso y reps: la misma serie de la última vez, o el objetivo de la rutina.
  private func prefill() {
    guard let item = current else { return }
    let done = doneCount(item.exerciseId)
    if let last = model.strength?.lastSets[item.exerciseId], !last.isEmpty {
      let set = last[min(done, last.count - 1)]
      weight = set.weight_kg
      reps = Double(max(1, set.reps))
    } else if let target = item.targetReps {
      reps = Double(max(1, target))
    }
    focus = .weight
  }

  private func move(_ delta: Int) {
    index = max(0, min(items.count - 1, index + delta))
    prefill()
  }

  private func logSet() {
    guard let item = current else { return }
    logged.append(LoggedSet(exerciseId: item.exerciseId, weightKg: weight, reps: Int(reps)))
    Haptics.play(.success)
    let done = doneCount(item.exerciseId)
    // Rutina: al completar las series objetivo pasa al siguiente ejercicio.
    if let target = item.targetSets, done >= target, index < items.count - 1 {
      move(1)
    } else {
      prefill()
    }
    rest.start(restSeconds)
  }

  private func finish() async {
    saving = true
    defer { saving = false }
    rest.stop()
    let heart = ClassManager.shared.isActive ? ClassManager.shared.currentHeart() : await workout.finish()
    do {
      outcome = try await model.saveStrength(sets: logged, heart: heart)
      Haptics.play(.success)
    } catch {
      Haptics.play(.failure)
      message = error.localizedDescription
    }
  }

  private func discard() {
    rest.stop()
    if !ClassManager.shared.isActive { workout.discard() }
    if !router.path.isEmpty { router.path.removeLast() }
  }
}

/// Lista de ejercicios: los usados últimamente primero y luego por grupo muscular.
struct ExercisePickerView: View {
  let onPick: (String) -> Void
  @EnvironmentObject private var model: AppModel
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      List {
        if let data = model.strength {
          let recent = data.recent.prefix(10).compactMap { data.exercise($0) }
          if !recent.isEmpty {
            Section("Recientes") {
              ForEach(recent) { row($0) }
            }
          }
          let groups = Dictionary(grouping: data.exercises, by: { $0.muscle_group })
          ForEach(groups.keys.sorted(), id: \.self) { group in
            Section(group) {
              ForEach(groups[group] ?? []) { row($0) }
            }
          }
        } else {
          ProgressView()
        }
      }
      .navigationTitle("Ejercicio")
    }
  }

  private func row(_ exercise: Exercise) -> some View {
    Button(exercise.name) {
      onPick(exercise.id)
      dismiss()
    }
  }
}

/// Descanso suelto (entre series sin abrir una sesión).
struct RestView: View {
  @StateObject private var rest = RestTimer()
  private let presets = [60, 90, 120, 180]

  var body: some View {
    VStack(spacing: 8) {
      if rest.active {
        Text(formatClock(rest.left))
          .font(.system(size: 50, weight: .heavy, design: .rounded))
          .monospacedDigit()
        ProgressView(value: Double(rest.total - rest.left), total: Double(max(1, rest.total)))
          .tint(IronFit.accent)
        HStack {
          Button("+30") { rest.add(30) }
          Button("Parar", role: .destructive) { rest.stop() }
        }
      } else {
        Text("Descanso")
          .font(.headline)
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 6) {
          ForEach(presets, id: \.self) { s in
            Button(formatClock(s)) { rest.start(s) }
              .tint(IronFit.accent)
          }
        }
      }
    }
    .navigationTitle("Descanso")
    .onDisappear { rest.stop() }
  }
}
