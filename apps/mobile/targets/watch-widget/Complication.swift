import SwiftUI
import WidgetKit

/// Copia del Snapshot de la app (targets/watch/Core/Snapshot.swift): si cambias
/// uno, cambia el otro.
struct Snapshot: Codable {
  static let key = "snapshot.v1"
  static let appGroup = "group.org.ironfitclub.app"

  var date: String
  var title: String
  var line: String
  var checkedIn: Bool
  var hasWod: Bool

  static func load() -> Snapshot? {
    guard let data = UserDefaults(suiteName: appGroup)?.data(forKey: key) else { return nil }
    return try? JSONDecoder().decode(Snapshot.self, from: data)
  }
}

private let accent = Color(red: 232 / 255, green: 75 / 255, blue: 31 / 255)

private func todayEC() -> String {
  let f = DateFormatter()
  f.calendar = Calendar(identifier: .gregorian)
  f.locale = Locale(identifier: "en_US_POSIX")
  f.timeZone = TimeZone(identifier: "America/Guayaquil")
  f.dateFormat = "yyyy-MM-dd"
  return f.string(from: Date())
}

private func nextMidnightEC() -> Date {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "America/Guayaquil") ?? .current
  let start = calendar.startOfDay(for: Date())
  return calendar.date(byAdding: .day, value: 1, to: start) ?? Date().addingTimeInterval(3600)
}

struct WodEntry: TimelineEntry {
  let date: Date
  /// nil = no hay datos de hoy (hay que abrir la app).
  let snapshot: Snapshot?
}

struct WodProvider: TimelineProvider {
  func placeholder(in context: Context) -> WodEntry {
    WodEntry(
      date: Date(),
      snapshot: Snapshot(date: todayEC(), title: "AMRAP 12'", line: "10 burpees", checkedIn: false, hasWod: true))
  }

  func getSnapshot(in context: Context, completion: @escaping (WodEntry) -> Void) {
    completion(context.isPreview ? placeholder(in: context) : current())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<WodEntry>) -> Void) {
    // Hasta medianoche muestra lo de hoy; a medianoche se vuelve a pedir
    // (sin abrir la app, el WOD del día nuevo aparece como "Abre Iron Fit").
    completion(Timeline(entries: [current()], policy: .after(nextMidnightEC())))
  }

  private func current() -> WodEntry {
    let snap = Snapshot.load()
    return WodEntry(date: Date(), snapshot: snap?.date == todayEC() ? snap : nil)
  }
}

struct ComplicationView: View {
  @Environment(\.widgetFamily) private var family
  let entry: WodEntry

  private var title: String {
    guard let s = entry.snapshot else { return "Abre Iron Fit" }
    if !s.hasWod { return "Sin WOD hoy" }
    return s.title.isEmpty ? "WOD de hoy" : s.title
  }

  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 0) {
          Image(systemName: entry.snapshot?.checkedIn == true ? "checkmark" : "dumbbell.fill")
            .font(.system(size: 16, weight: .bold))
          Text("WOD")
            .font(.system(size: 10, weight: .heavy))
        }
      }
      .widgetAccentable()
    case .accessoryInline:
      Text(entry.snapshot?.checkedIn == true ? "✓ \(title)" : title)
    case .accessoryCorner:
      Image(systemName: "dumbbell.fill")
        .font(.system(size: 20, weight: .bold))
        .widgetLabel(title)
        .widgetAccentable()
    default:
      VStack(alignment: .leading, spacing: 1) {
        HStack(spacing: 4) {
          Text("IRON FIT")
            .font(.system(size: 12, weight: .heavy))
            .foregroundStyle(accent)
            .widgetAccentable()
          if entry.snapshot?.checkedIn == true {
            Image(systemName: "checkmark.circle.fill")
              .font(.system(size: 11))
          }
        }
        Text(title)
          .font(.headline)
          .lineLimit(1)
        if let line = entry.snapshot?.line, !line.isEmpty, entry.snapshot?.hasWod == true {
          Text(line)
            .font(.caption2)
            .lineLimit(2)
            .foregroundStyle(.secondary)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

@main
struct IronFitComplication: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "IronFitWod", provider: WodProvider()) { entry in
      ComplicationView(entry: entry)
        .containerBackground(for: .widget) { Color.clear }
    }
    .configurationDisplayName("WOD de hoy")
    .description("El WOD del día y tu entrada al gimnasio.")
    .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline, .accessoryCorner])
  }
}
