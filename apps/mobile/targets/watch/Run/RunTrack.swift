import Foundation

// Cálculos del recorrido: los mismos filtros y la misma ruta guardada que el
// iPhone (src/features/gps/geo.ts y recorder.ts). Si cambias uno, cambia el
// otro. Solo Foundation, para poder probarlo fuera del reloj.

/// Deportes que se graban con GPS (igual que `sport` en la tabla activities).
enum RunSport: String, Codable, CaseIterable, Identifiable {
  case run, walk, hike, bike, other

  /// Los que se eligen en el reloj ("otro" solo llega desde el iPhone).
  static let choices: [RunSport] = [.run, .walk, .hike, .bike]

  var id: String { rawValue }

  var label: String {
    switch self {
    case .run: return "Correr"
    case .walk: return "Caminar"
    case .hike: return "Montaña"
    case .bike: return "Bici"
    case .other: return "Actividad"
    }
  }

  var icon: String {
    switch self {
    case .run: return "figure.run"
    case .walk: return "figure.walk"
    case .hike: return "figure.hiking"
    case .bike: return "figure.outdoor.cycle"
    case .other: return "figure.mixed.cardio"
    }
  }
}

struct RunPoint: Codable, Equatable {
  var lat: Double
  var lng: Double
  /// Instante (segundos desde 1970).
  var t: Double
  /// Segundos de actividad en ese punto, sin contar las pausas.
  var e: Double
  /// Tramo: sube al reanudar (no se suma la distancia entre tramos).
  var seg: Int
}

/// El recorrido que se va grabando. Distancia, desnivel y tiempos por
/// kilómetro se acumulan con cada punto, sin recorrer la lista entera.
struct RunTrack: Codable, Equatable {
  /// Peor que esto (m) se descarta: suele ser el GPS "buscando".
  static let maxAccuracy = 35.0
  /// Movimientos menores (m) son ruido de estar quieto.
  static let minStep = 4.0
  /// Más rápido que esto (m/s) es un salto del GPS.
  static let maxSpeed = 50.0

  private(set) var points: [RunPoint] = []
  /// Metros.
  private(set) var distance = 0.0
  /// Desnivel positivo (m), con histéresis de 4 m.
  private(set) var elevation = 0.0
  /// Segundos de cada kilómetro completo.
  private(set) var splits: [Int] = []

  private var seg = 0
  private var jumps = 0
  private var altitudeRef: Double?
  private var kmStart = 0.0

  /// Al reanudar tras una pausa.
  mutating func newSegment() {
    seg += 1
    jumps = 0
    altitudeRef = nil
  }

  /// `true` si el punto entró al recorrido.
  @discardableResult
  mutating func add(lat: Double, lng: Double, altitude: Double?, accuracy: Double, time: Double, elapsed: Double) -> Bool {
    guard accuracy >= 0, accuracy <= Self.maxAccuracy else { return false }
    var point = RunPoint(
      lat: (lat * 1e6).rounded() / 1e6, lng: (lng * 1e6).rounded() / 1e6, t: time, e: elapsed, seg: seg)

    if let last = points.last, last.seg == seg {
      guard time > last.t else { return false }
      let step = RunGeo.distance(last.lat, last.lng, point.lat, point.lng)
      guard step >= Self.minStep else { return false }
      if step / (time - last.t) > Self.maxSpeed {
        // Un salto suelto se ignora; tres seguidos quieren decir que el malo
        // era el anterior: se sigue desde aquí sin sumar el salto.
        jumps += 1
        guard jumps >= 3 else { return false }
        newSegment()
        point.seg = seg
      } else {
        advance(step, from: last.e, to: elapsed)
      }
    }
    jumps = 0

    if let altitude {
      if let ref = altitudeRef {
        if altitude > ref + 4 {
          elevation += altitude - ref
          altitudeRef = altitude
        } else if altitude < ref - 4 {
          altitudeRef = altitude
        }
      } else {
        altitudeRef = altitude
      }
    }
    points.append(point)
    return true
  }

  /// Suma la distancia y anota los kilómetros que se completaron en este paso.
  private mutating func advance(_ step: Double, from e0: Double, to e1: Double) {
    let before = distance
    distance += step
    while distance >= Double(splits.count + 1) * 1000 {
      let fraction = (Double(splits.count + 1) * 1000 - before) / step
      let at = e0 + (e1 - e0) * fraction
      splits.append(Int((at - kmStart).rounded()))
      kmStart = at
    }
  }

  /// Ritmo de los últimos 30 s (segundos por km), o nil si casi no se mueve.
  func currentPace(now: Double, window: Double = 30) -> Double? {
    var meters = 0.0
    var first: RunPoint?
    var previous: RunPoint?
    for point in points.reversed() {
      if point.t < now - window { break }
      if let previous, previous.seg == point.seg {
        meters += RunGeo.distance(point.lat, point.lng, previous.lat, previous.lng)
      }
      previous = point
      first = point
    }
    guard let first, let last = points.last, meters >= 20, last.t > first.t else { return nil }
    return (last.t - first.t) / (meters / 1000)
  }

  /// Los tramos para dibujarlos, con un tope de puntos.
  func segments(maxPoints: Int) -> [[RunPoint]] {
    let stride = max(1, points.count / max(1, maxPoints))
    var out: [[RunPoint]] = []
    for (i, point) in points.enumerated() {
      let starts = out.last?.last?.seg != point.seg
      let ends = i + 1 == points.count || points[i + 1].seg != point.seg
      if starts {
        out.append([point])
      } else if ends || i % stride == 0 {
        out[out.count - 1].append(point)
      }
    }
    return out
  }

  /// La ruta que se guarda: sin los extremos (para no mostrar dónde vive el
  /// socio), simplificada y de tamaño acotado.
  func routeForStorage() -> String? {
    guard points.count >= 2 else { return nil }
    let trimmed = RunGeo.trimEnds(points.map { ($0.lat, $0.lng) }, meters: 200)
    for tolerance in [4.0, 8, 15, 30, 60] {
      let encoded = RunGeo.encode(RunGeo.simplify(trimmed, tolerance: tolerance))
      if encoded.count <= 50000 { return encoded }
    }
    return nil
  }
}

enum RunGeo {
  typealias LatLng = (Double, Double)

  private static let radius = 6_371_000.0

  private static func rad(_ degrees: Double) -> Double { degrees * .pi / 180 }

  /// Metros entre dos puntos (haversine).
  static func distance(_ aLat: Double, _ aLng: Double, _ bLat: Double, _ bLng: Double) -> Double {
    let sLat = sin(rad(bLat - aLat) / 2)
    let sLng = sin(rad(bLng - aLng) / 2)
    let h = sLat * sLat + cos(rad(aLat)) * cos(rad(bLat)) * sLng * sLng
    return 2 * radius * asin(min(1, h.squareRoot()))
  }

  /// Quita los primeros y últimos `meters` (solo del dibujo).
  static func trimEnds(_ points: [LatLng], meters: Double) -> [LatLng] {
    guard points.count >= 3 else { return points }
    func step(_ a: Int, _ b: Int) -> Double { distance(points[a].0, points[a].1, points[b].0, points[b].1) }
    let total = (1..<points.count).reduce(0.0) { $0 + step($1 - 1, $1) }
    if total < meters * 4 { return points }
    var start = 0
    var acc = 0.0
    while start < points.count - 1, acc < meters {
      acc += step(start, start + 1)
      start += 1
    }
    var end = points.count - 1
    acc = 0
    while end > start, acc < meters {
      acc += step(end, end - 1)
      end -= 1
    }
    return Array(points[start...end])
  }

  /// Douglas-Peucker con tolerancia en metros.
  static func simplify(_ points: [LatLng], tolerance: Double) -> [LatLng] {
    guard points.count > 2 else { return points }
    let lat0 = points.reduce(0.0) { $0 + $1.0 } / Double(points.count)
    let k = cos(rad(lat0))
    let xy = points.map { (x: rad($0.1) * radius * k, y: rad($0.0) * radius) }
    var keep = [Bool](repeating: false, count: points.count)
    keep[0] = true
    keep[points.count - 1] = true
    var stack = [(0, points.count - 1)]
    while let (a, b) = stack.popLast() {
      let dx = xy[b].x - xy[a].x
      let dy = xy[b].y - xy[a].y
      let len2 = dx * dx + dy * dy
      var maxD = 0.0
      var index = -1
      var i = a + 1
      while i < b {
        var t = len2 > 0 ? ((xy[i].x - xy[a].x) * dx + (xy[i].y - xy[a].y) * dy) / len2 : 0
        t = max(0, min(1, t))
        let ex = xy[i].x - (xy[a].x + t * dx)
        let ey = xy[i].y - (xy[a].y + t * dy)
        let d = (ex * ex + ey * ey).squareRoot()
        if d > maxD {
          maxD = d
          index = i
        }
        i += 1
      }
      if maxD > tolerance, index > 0 {
        keep[index] = true
        stack.append((a, index))
        stack.append((index, b))
      }
    }
    return points.indices.filter { keep[$0] }.map { points[$0] }
  }

  /// Polyline de Google, precisión 5.
  static func encode(_ points: [LatLng]) -> String {
    var out = [UInt8]()
    func append(_ value: Int) {
      var n = value < 0 ? ~(value << 1) : value << 1
      while n >= 0x20 {
        out.append(UInt8((0x20 | (n & 0x1f)) + 63))
        n >>= 5
      }
      out.append(UInt8(n + 63))
    }
    var lastLat = 0
    var lastLng = 0
    for (lat, lng) in points {
      // Igual que Math.round en el iPhone (los .5 hacia arriba).
      let la = Int((lat * 1e5 + 0.5).rounded(.down))
      let ln = Int((lng * 1e5 + 0.5).rounded(.down))
      append(la - lastLat)
      append(ln - lastLng)
      lastLat = la
      lastLng = ln
    }
    return String(decoding: out, as: UTF8.self)
  }
}

/// Ritmo "5:32" (s/km); en bici, velocidad "24,5" (km/h).
func formatPace(_ secondsPerKm: Double?, sport: RunSport) -> String {
  guard let secondsPerKm, secondsPerKm > 0, secondsPerKm < 6000 else { return "—" }
  if sport == .bike {
    return String(format: "%.1f", 3600 / secondsPerKm).replacingOccurrences(of: ".", with: ",")
  }
  let s = Int(secondsPerKm.rounded())
  return String(format: "%d:%02d", s / 60, s % 60)
}

/// "5,02" (km).
func formatKm(_ meters: Double) -> String {
  // Hacia abajo: no mostrar "1,00" antes de completar el kilómetro.
  let km = (meters / 10).rounded(.down) / 100
  return String(format: "%.2f", km).replacingOccurrences(of: ".", with: ",")
}
