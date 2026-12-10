import Foundation

/// El WOD se guarda como HTML del editor del panel. En el reloj se muestra como
/// texto: misma idea que wodSections() de la app (features/wod/wod-parts.ts),
/// en versión simple.
enum WodText {
  private static let warmupPattern =
    "calentamiento|warm.?up|movilidad|activaci[oó]n|estiramiento|enfriamiento|cool.?down"

  private static let plainTitlePattern =
    "^(calentamiento|warm.?up|movilidad|activaci[oó]n|fase\\s*\\d+|parte\\s*\\d+|bloque\\s*\\d+|fuerza|strength|t[eé]cnica|skill|wod\\b|metcon|pda\\b|finalizador|finisher|enfriamiento|cool.?down|estiramiento|accesorios|core\\b|[a-f][.)]\\s)"

  private static let entities: [(String, String)] = [
    ("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&amp;", "&"),
  ]

  static func matches(_ text: String, _ pattern: String) -> Bool {
    text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
  }

  static func isWarmup(_ title: String) -> Bool { matches(title, warmupPattern) }

  /// HTML → líneas de texto sin vacías.
  static func plainLines(_ html: String) -> [String] {
    var s = html.replacingOccurrences(of: "\r", with: "").replacingOccurrences(of: "\n", with: "")
    s = s.replacingOccurrences(of: "<br\\s*/?>", with: "\n", options: [.regularExpression, .caseInsensitive])
    s = s.replacingOccurrences(of: "<li[^>]*>", with: "\n• ", options: [.regularExpression, .caseInsensitive])
    s = s.replacingOccurrences(
      of: "</?(p|div|h[1-6]|ul|ol|li)(\\s[^>]*)?>", with: "\n", options: [.regularExpression, .caseInsensitive])
    s = s.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
    for (entity, char) in entities {
      s = s.replacingOccurrences(of: entity, with: char, options: .caseInsensitive)
    }
    return s.components(separatedBy: "\n")
      .map { $0.trimmingCharacters(in: .whitespaces) }
      .filter { !$0.isEmpty && $0 != "•" }
  }

  /// Fila de daily_workouts (leída con "*") → secciones.
  static func dayWod(from row: [String: Any]) -> DayWod? {
    if let raw = row["sections"] as? [[String: Any]] {
      var out: [WodSection] = []
      for item in raw {
        let title = ((item["title"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let lines = plainLines((item["html"] as? String) ?? "")
        if title.isEmpty && lines.isEmpty { continue }
        let scored = (item["scored"] as? Bool) ?? !isWarmup(title)
        out.append(WodSection(id: out.count, title: title, lines: lines, scored: scored))
      }
      if !out.isEmpty { return DayWod(sections: out) }
    }
    if let content = row["content"] as? String {
      let lines = plainLines(content)
      if !lines.isEmpty { return DayWod(sections: guessSections(lines)) }
    }
    return nil
  }

  /// Días guardados antes de las secciones: se adivinan los títulos.
  private static func guessSections(_ lines: [String]) -> [WodSection] {
    var groups: [(title: String, lines: [String])] = []
    for line in lines {
      if isTitle(line) {
        groups.append((title: line.trimmingCharacters(in: CharacterSet(charactersIn: " :")), lines: []))
      } else {
        if groups.isEmpty { groups.append((title: "", lines: [])) }
        groups[groups.count - 1].lines.append(line)
      }
    }
    return groups.enumerated().map { index, group in
      WodSection(id: index, title: group.title, lines: group.lines, scored: !isWarmup(group.title))
    }
  }

  private static func isTitle(_ line: String) -> Bool {
    guard line.count <= 50, let first = line.first else { return false }
    if "-•*→".contains(first) || first.isNumber { return false }
    if matches(line, plainTitlePattern) { return true }
    let letters = line.filter { $0.isLetter }
    return letters.count >= 4 && letters == letters.uppercased() && line.count <= 40
  }

  // MARK: - Pistas para el cronómetro y el resultado

  /// Formato de resultado más probable según la sección (como guessType en la app).
  static func guessScore(_ section: WodSection?) -> ScoreType {
    guard let section else { return .time }
    let text = ([section.title] + section.lines.prefix(1)).joined(separator: " ")
    if matches(text, "amrap") { return .rounds }
    if matches(text, "max\\s*reps|reps?\\s*max|m[aá]ximo de rep") { return .reps }
    if matches(text, "\\b\\d*\\s*rm\\b|\\b\\d+\\s*x\\s*\\d+\\b|fuerza|carga|peso|\\bkg\\b|heavy") { return .load }
    return .time
  }

  /// Cronómetro sugerido: "AMRAP 12'", "EMOM 10", "Tabata", "For Time (cap 15)".
  static func timerHint(_ section: WodSection?) -> (kind: TimerKind, minutes: Int)? {
    guard let section else { return nil }
    let text = ([section.title] + section.lines.prefix(2)).joined(separator: " ")
    if let m = minutes(near: "amrap", in: text) { return (.amrap, m) }
    if let m = minutes(near: "emom", in: text) { return (.emom, m) }
    if matches(text, "tabata") { return (.tabata, 4) }
    if matches(text, "for\\s*time|por\\s*tiempo|rondas") { return (.forTime, minutes(near: "cap", in: text) ?? 0) }
    return nil
  }

  private static func minutes(near word: String, in text: String) -> Int? {
    let patterns = [
      "\(word)\\s*(?:de\\s*)?(\\d{1,3})",
      "(\\d{1,3})\\s*(?:'|’|´|min(?:utos)?)?\\s*\(word)",
    ]
    for pattern in patterns {
      guard let re = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { continue }
      let range = NSRange(text.startIndex..., in: text)
      if let match = re.firstMatch(in: text, range: range),
        let r = Range(match.range(at: 1), in: text),
        let n = Int(text[r]), n > 0, n <= 120
      {
        return n
      }
    }
    return nil
  }
}
