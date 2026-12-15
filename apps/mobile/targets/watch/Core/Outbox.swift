import Foundation

/// Lo que no se pudo enviar por falta de internet: se reintenta al abrir la app
/// o al volver la conexión (como lib/offline/outbox.ts en el iPhone).
struct PendingWrite: Codable, Identifiable {
  enum Kind: String, Codable {
    case wod, strength, run
    case classSession
  }

  var id = UUID()
  var kind: Kind
  var memberId: String
  var userId: String
  var date: String
  var score: WodScore?
  var sets: [LoggedSet]?
  var heart: HeartSummary?
  var run: RunPayload?
  var clase: ClassPayload?
}

enum Outbox {
  private static let key = "outbox.v1"

  static func all() -> [PendingWrite] {
    guard let data = UserDefaults.standard.data(forKey: key) else { return [] }
    return (try? JSONDecoder().decode([PendingWrite].self, from: data)) ?? []
  }

  private static func save(_ items: [PendingWrite]) {
    if let data = try? JSONEncoder().encode(items) { UserDefaults.standard.set(data, forKey: key) }
  }

  static func add(_ item: PendingWrite) {
    var items = all()
    // Un resultado de WOD por día: el último reemplaza al anterior.
    if item.kind == .wod {
      items.removeAll { $0.kind == .wod && $0.date == item.date && $0.memberId == item.memberId }
    }
    items.append(item)
    save(items)
  }

  static func remove(_ id: UUID) {
    save(all().filter { $0.id != id })
  }

  static func clear() {
    UserDefaults.standard.removeObject(forKey: key)
  }

  /// Envía lo pendiente. Se detiene al primer error de red; descarta lo que el
  /// servidor rechaza (no se va a arreglar reintentando).
  static func flush() async -> Int {
    var sent = 0
    loop: for item in all() {
      do {
        switch item.kind {
        case .wod:
          if let score = item.score {
            try await API.saveWodResult(memberId: item.memberId, date: item.date, score: score, heart: item.heart)
          }
        case .strength:
          try await API.saveStrength(
            memberId: item.memberId, userId: item.userId, date: item.date, sets: item.sets ?? [], heart: item.heart)
        case .run:
          if let run = item.run { _ = try await API.saveRun(run) }
        case .classSession:
          if let clase = item.clase { try await API.saveClass(memberId: item.memberId, clase) }
        }
        remove(item.id)
        sent += 1
      } catch APIError.offline {
        break loop
      } catch APIError.notLinked {
        break loop
      } catch APIError.sessionEnded {
        break loop
      } catch APIError.server(let status, _) where status >= 500 {
        // El servidor está fallando: se reintenta después, no se descarta.
        break loop
      } catch {
        remove(item.id)
      }
    }
    return sent
  }
}
