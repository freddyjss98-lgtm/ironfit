import Foundation

/// Una sección de la clase mientras se va tomando el tiempo.
struct ClassSplit: Codable, Hashable {
  var title: String
  var start: Date?
  var end: Date?
  /// Segundos en pausa dentro de esta sección.
  var paused: TimeInterval = 0
  var hrSum = 0
  var hrCount = 0
  var hrMax = 0
  /// Calorías activas acumuladas de la sesión al empezar y al terminar la sección.
  var kcalStart: Double = 0
  var kcalEnd: Double?
}

/// Una sección ya cerrada, como se guarda en wod_sessions.splits (igual que
/// Split en src/features/clase/clase.ts).
struct ClassSplitOut: Codable, Hashable {
  var title: String
  /// Segundos de reloj desde el inicio (con pausas).
  var from: Int
  var to: Int
  /// Lo que duró sin pausas.
  var seconds: Int
  var avgHR: Int?
  var maxHR: Int?
  var kcal: Int?

  var json: [String: Any] {
    [
      "title": title, "from": from, "to": to, "seconds": seconds,
      "avg_hr": avgHR.map { $0 as Any } ?? NSNull(),
      "max_hr": maxHR.map { $0 as Any } ?? NSNull(),
      "kcal": kcal.map { $0 as Any } ?? NSNull(),
    ]
  }

  var heart: HeartSummary { HeartSummary(avgHR: avgHR, maxHR: maxHR, kcal: kcal) }
}

/// Los tiempos de una clase por secciones. Todo sale de fechas (no de sumar
/// ticks): no se desfasa si el sistema duerme la app. Solo Foundation, para
/// poder probarlo fuera del reloj.
///
/// La misma cuenta vive en src/features/clase/ (clase.ts y phone-class.ts).
struct ClassTrack: Codable {
  /// Un punto del pulso cada tantos segundos (hr_series).
  static let seriesStep: TimeInterval = 5
  /// 6 h a un punto cada 5 s (el tope de la base).
  static let seriesMax = 4320
  /// Secciones más cortas que esto se descartan (se tocó Siguiente para saltarla).
  static let minSeconds = 5

  var startedAt: Date
  var splits: [ClassSplit]
  var index = 0
  var pausedAt: Date?
  /// Pulso cada 5 s desde el inicio (nil donde no hubo lectura).
  var series: [Int?] = []

  init(titles: [String], at date: Date, kcal: Double = 0) {
    let names = titles.isEmpty ? ["Clase"] : titles
    startedAt = date
    splits = names.map { ClassSplit(title: $0) }
    splits[0].start = date
    splits[0].kcalStart = kcal
  }

  var current: ClassSplit { splits[index] }
  var nextTitle: String? { index + 1 < splits.count ? splits[index + 1].title : nil }
  var isPaused: Bool { pausedAt != nil }

  /// Cierra la sección actual y abre la siguiente. false si era la última.
  @discardableResult
  mutating func next(at date: Date, kcal: Double) -> Bool {
    guard index + 1 < splits.count else { return false }
    close(at: date, kcal: kcal)
    index += 1
    splits[index].start = date
    splits[index].kcalStart = kcal
    return true
  }

  /// Cierra la sección actual (al pasar a la siguiente o al terminar).
  mutating func close(at date: Date, kcal: Double) {
    guard splits[index].end == nil else { return }
    if let pausedAt {
      splits[index].paused += max(0, date.timeIntervalSince(pausedAt))
      self.pausedAt = nil
    }
    splits[index].end = date
    splits[index].kcalEnd = kcal
  }

  mutating func pause(at date: Date) {
    guard pausedAt == nil, splits[index].end == nil else { return }
    pausedAt = date
  }

  mutating func resume(at date: Date) {
    guard let pausedAt else { return }
    splits[index].paused += max(0, date.timeIntervalSince(pausedAt))
    self.pausedAt = nil
  }

  /// Un latido del sensor: cuenta en la sección actual y en la serie.
  mutating func addHeart(_ bpm: Int, at date: Date) {
    guard (30...250).contains(bpm), pausedAt == nil, splits[index].end == nil else { return }
    splits[index].hrSum += bpm
    splits[index].hrCount += 1
    splits[index].hrMax = max(splits[index].hrMax, bpm)
    let slot = Int(date.timeIntervalSince(startedAt) / Self.seriesStep)
    guard slot >= 0, slot < Self.seriesMax else { return }
    if series.count <= slot { series.append(contentsOf: Array(repeating: nil, count: slot - series.count + 1)) }
    series[slot] = bpm
  }

  /// Segundos de una sección sin pausas (la actual, hasta `date`).
  func seconds(of i: Int, at date: Date) -> TimeInterval {
    let s = splits[i]
    guard let start = s.start else { return 0 }
    let end = s.end ?? date
    var paused = s.paused
    if i == index, s.end == nil, let pausedAt { paused += max(0, end.timeIntervalSince(pausedAt)) }
    return max(0, end.timeIntervalSince(start) - paused)
  }

  /// Segundos de toda la clase sin pausas.
  func elapsed(at date: Date) -> TimeInterval {
    splits.indices.reduce(0) { $0 + seconds(of: $1, at: date) }
  }

  /// Pulso medio, máximo y calorías de la sección actual hasta ahora.
  func currentHeart(kcal: Double) -> HeartSummary {
    let s = splits[index]
    return HeartSummary(
      avgHR: s.hrCount > 0 ? Int((Double(s.hrSum) / Double(s.hrCount)).rounded()) : nil,
      maxHR: s.hrMax > 0 ? s.hrMax : nil,
      kcal: Self.kcal(from: s.kcalStart, to: s.kcalEnd ?? kcal))
  }

  /// Las secciones hechas, listas para guardar. Las de menos de 5 s (saltadas)
  /// no van, salvo que sea la única.
  func output(at date: Date) -> [ClassSplitOut] {
    let done = splits.indices.filter { splits[$0].start != nil }
    let out = done.map { i -> ClassSplitOut in
      let s = splits[i]
      return ClassSplitOut(
        title: s.title,
        from: Int(s.start!.timeIntervalSince(startedAt).rounded()),
        to: Int((s.end ?? date).timeIntervalSince(startedAt).rounded()),
        seconds: Int(seconds(of: i, at: date).rounded()),
        avgHR: s.hrCount > 0 ? Int((Double(s.hrSum) / Double(s.hrCount)).rounded()) : nil,
        maxHR: s.hrMax > 0 ? s.hrMax : nil,
        kcal: Self.kcal(from: s.kcalStart, to: s.kcalEnd))
    }
    let kept = out.filter { $0.seconds >= Self.minSeconds }
    return kept.isEmpty ? Array(out.prefix(1)) : kept
  }

  /// Totales armados con las secciones (si Salud no devolvió el resumen).
  static func totals(_ splits: [ClassSplitOut], series: [Int?]) -> HeartSummary {
    let beats = series.compactMap { $0 }
    let kcal = splits.compactMap(\.kcal).reduce(0, +)
    return HeartSummary(
      avgHR: beats.isEmpty ? nil : Int((Double(beats.reduce(0, +)) / Double(beats.count)).rounded()),
      maxHR: beats.max(),
      kcal: kcal > 0 ? min(kcal, 5000) : nil)
  }

  private static func kcal(from start: Double, to end: Double?) -> Int? {
    guard let end, end > start else { return nil }
    return min(5000, Int((end - start).rounded()))
  }
}

/// Lo que se guarda de una clase en Iron Fit (tabla wod_sessions).
struct ClassPayload: Codable {
  /// Id propio: reintentar no la duplica (external_id "watch:<id>").
  var id: String
  var date: String
  var startedAt: Date
  var endedAt: Date
  var seconds: Int
  var splits: [ClassSplitOut]
  var series: [Int?]
  var heart: HeartSummary?
}
