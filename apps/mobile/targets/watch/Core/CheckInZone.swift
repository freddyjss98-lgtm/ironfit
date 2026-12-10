import Foundation

/// Lo que la base dice para el check-in por ubicación (RPC my_checkin_zone).
/// Igual que src/features/checkin/zone.ts.
struct CheckInZone: Decodable {
  /// `nil`: el socio todavía no decide (se prende en la app del iPhone).
  let auto: Bool?
  /// Membresía activa.
  let active: Bool
  /// Horario de clases (desde 30 min antes) y sin feriado.
  let open: Bool
  /// Cómo se registró la entrada de hoy, si ya hay una.
  let today_source: String?
  let lat: Double
  let lng: Double
  let radius_m: Double

  /// Con peor precisión que esto no se puede decir si está en el gimnasio.
  static let maxAccuracy = 100.0
  /// Margen por el error del GPS (bajo techo se equivoca más).
  static let maxSlack = 50.0

  func contains(latitude: Double, longitude: Double, accuracy: Double) -> Bool {
    // En Core Location una precisión negativa es una posición inválida.
    guard accuracy >= 0, accuracy <= Self.maxAccuracy else { return false }
    return distance(latitude: latitude, longitude: longitude) <= radius_m + min(accuracy, Self.maxSlack)
  }

  /// Metros hasta el gimnasio (haversine).
  func distance(latitude: Double, longitude: Double) -> Double {
    let rad = Double.pi / 180
    let dLat = (latitude - lat) * rad
    let dLng = (longitude - lng) * rad
    let h = pow(sin(dLat / 2), 2) + cos(lat * rad) * cos(latitude * rad) * pow(sin(dLng / 2), 2)
    return 2 * 6_371_000 * asin(min(1, h.squareRoot()))
  }
}
