import Foundation

struct IdRow: Decodable {
  let id: String
}

struct Member: Decodable {
  let id: String
  let full_name: String
}

// MARK: - WOD

/// Una sección del WOD del día ya en texto ("B. Fase 1" + sus líneas).
struct WodSection: Identifiable, Hashable, Codable {
  let id: Int
  let title: String
  let lines: [String]
  /// Se anota resultado (no es calentamiento ni enfriamiento).
  let scored: Bool
}

struct DayWod: Equatable, Codable {
  let sections: [WodSection]

  /// La primera parte que se puntúa (o la primera, si ninguna).
  var main: WodSection? { sections.first(where: { $0.scored && !$0.title.isEmpty }) ?? sections.first }
}

/// Formatos de resultado (igual que score_type en wod_results).
enum ScoreType: String, CaseIterable, Identifiable, Codable {
  case time, rounds, load, reps

  var id: String { rawValue }

  var label: String {
    switch self {
    case .time: return "Tiempo"
    case .rounds: return "Rondas"
    case .load: return "Kilos"
    case .reps: return "Reps"
    }
  }
}

/// Resultado del WOD del día.
struct WodScore: Codable, Equatable {
  var type: ScoreType
  var timeSeconds: Int?
  var capped: Bool = false
  var rounds: Int?
  var reps: Int?
  var loadKg: Double?
  var rx: Bool = true
}

// MARK: - Fuerza

struct Exercise: Decodable, Identifiable, Hashable {
  let id: String
  let name: String
  let muscle_group: String
}

struct RoutineExercise: Decodable, Hashable {
  let exercise_id: String
  let position: Int
  let target_sets: Int?
  let target_reps: Int?
}

struct Routine: Decodable, Identifiable, Hashable {
  let id: String
  let name: String
  let routine_exercises: [RoutineExercise]

  var ordered: [RoutineExercise] { routine_exercises.sorted { $0.position < $1.position } }
}

struct PastSet: Decodable, Hashable {
  let exercise_id: String
  let set_number: Int
  let weight_kg: Double
  let reps: Int
}

struct StrengthData {
  var exercises: [Exercise]
  var routines: [Routine]
  /// Series de la última sesión en que se hizo cada ejercicio (para precargar).
  var lastSets: [String: [PastSet]]
  /// Ejercicios usados últimamente, del más reciente al más viejo.
  var recent: [String]

  func exercise(_ id: String) -> Exercise? { exercises.first(where: { $0.id == id }) }
}

/// Una serie anotada en el reloj.
struct LoggedSet: Codable, Hashable {
  var exerciseId: String
  var weightKg: Double
  var reps: Int
}

/// Lo que midió el reloj durante el entrenamiento.
struct HeartSummary: Codable, Hashable {
  var avgHR: Int?
  var maxHR: Int?
  var kcal: Int?

  var isEmpty: Bool { avgHR == nil && maxHR == nil && kcal == nil }
}
