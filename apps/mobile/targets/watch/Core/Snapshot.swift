import Foundation

/// Lo que muestra la complicación de la esfera. La app lo escribe en el App
/// Group y el widget lo lee (targets/watch-widget/Snapshot.swift es la copia
/// del widget: si cambias uno, cambia el otro).
struct Snapshot: Codable {
  static let key = "snapshot.v1"

  /// Día (yyyy-MM-dd, Ecuador) al que corresponde.
  var date: String
  /// Título de la parte principal del WOD ("WOD", "AMRAP 12'").
  var title: String
  /// Primera línea de esa parte.
  var line: String
  var checkedIn: Bool
  var hasWod: Bool

  func save() {
    guard let defaults = UserDefaults(suiteName: IronFit.appGroup),
      let data = try? JSONEncoder().encode(self)
    else { return }
    defaults.set(data, forKey: Self.key)
  }

  static func clear() {
    UserDefaults(suiteName: IronFit.appGroup)?.removeObject(forKey: key)
  }
}
