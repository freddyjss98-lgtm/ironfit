import Foundation
import SwiftUI

/// Valores compartidos del reloj.
enum IronFit {
  /// App Group compartido con la complicación (targets/watch-widget).
  static let appGroup = "group.org.ironfitclub.app"

  static let accent = Color(red: 232 / 255, green: 75 / 255, blue: 31 / 255)
  static let card = Color(white: 0.13)
  static let mute = Color(white: 0.6)
  static let ok = Color(red: 0.2, green: 0.78, blue: 0.45)
}

/// Fechas como las maneja la base: "yyyy-MM-dd" en hora de Ecuador
/// (la base es UTC, pero el "hoy" del gimnasio es America/Guayaquil).
enum ECDate {
  static let timeZone = TimeZone(identifier: "America/Guayaquil") ?? TimeZone(secondsFromGMT: -5 * 3600)!

  private static var calendar: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = timeZone
    return c
  }

  private static let formatter: DateFormatter = {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = timeZone
    f.dateFormat = "yyyy-MM-dd"
    return f
  }()

  static func ymd(_ date: Date) -> String { formatter.string(from: date) }

  static func today() -> String { ymd(Date()) }

  /// 0 = domingo … 6 = sábado (igual que getUTCDay en la app y day_of_week en la base).
  static func dayOfWeek(_ date: Date = Date()) -> Int {
    calendar.component(.weekday, from: date) - 1
  }

  /// Lunes de la semana de esa fecha (week_start de weekly_programs).
  static func monday(of date: Date = Date()) -> String {
    let dow = dayOfWeek(date)
    let back = dow == 0 ? -6 : -(dow - 1)
    let monday = calendar.date(byAdding: .day, value: back, to: date) ?? date
    return ymd(monday)
  }

  /// "Martes 10 de diciembre".
  static func longToday() -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "es_EC")
    f.timeZone = timeZone
    f.dateFormat = "EEEE d 'de' MMMM"
    let s = f.string(from: Date())
    return s.prefix(1).uppercased() + s.dropFirst()
  }

  /// Próxima medianoche en Ecuador (para refrescar la complicación).
  static func nextMidnight() -> Date {
    let start = calendar.startOfDay(for: Date())
    return calendar.date(byAdding: .day, value: 1, to: start) ?? Date().addingTimeInterval(3600)
  }
}

/// "18:42" / "1:05:10".
func formatClock(_ seconds: Int) -> String {
  let s = max(0, seconds)
  let h = s / 3600
  let m = (s % 3600) / 60
  let r = s % 60
  if h > 0 { return String(format: "%d:%02d:%02d", h, m, r) }
  return String(format: "%d:%02d", m, r)
}

/// "80" / "82,5".
func formatKg(_ kg: Double) -> String {
  if kg.rounded() == kg { return String(Int(kg)) }
  return String(format: "%.1f", kg).replacingOccurrences(of: ".", with: ",")
}
