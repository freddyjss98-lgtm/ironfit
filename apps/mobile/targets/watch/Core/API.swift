import Foundation

/// Consultas a la base. Son las mismas que hace la app del iPhone (mismo RLS):
/// ver use-day-wod.ts, use-wod.ts, use-strength.ts, check-in.tsx.
enum API {
  private static var db: Supabase { Supabase.shared }

  private static func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
    do {
      return try JSONDecoder().decode(T.self, from: data)
    } catch {
      throw APIError.server(status: 0, message: "Respuesta inesperada del servidor.")
    }
  }

  /// `nil` → `NSNull()` para mandar null en el JSON.
  private static func nullable<T>(_ value: T?) -> Any {
    if let value { return value }
    return NSNull()
  }

  // MARK: - Socio y acceso

  static func member(userId: String) async throws -> Member? {
    let data = try await db.request("/rest/v1/members?select=id,full_name&user_id=eq.\(userId)&deleted_at=is.null&limit=1")
    return try decode([Member].self, data).first
  }

  /// ¿Puede usar las herramientas? Con la membresía digital lo decide la RPC
  /// my_app_access; mientras no exista, membresía activa del gimnasio
  /// (igual que use-active.ts).
  static func hasAccess(memberId: String) async throws -> Bool {
    do {
      let data = try await db.request("/rest/v1/rpc/my_app_access", method: "POST", body: [String: Any]())
      if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let access = json["access"] as? Bool
      {
        return access
      }
    } catch APIError.server(let status, _) where status == 404 {
      // La función todavía no está en la base: se usa la regla anterior.
    }
    let data = try await db.request(
      "/rest/v1/memberships?select=id&member_id=eq.\(memberId)&status=eq.active&end_date=gte.\(ECDate.today())&limit=1")
    return !(try decode([IdRow].self, data)).isEmpty
  }

  // MARK: - Asistencia

  static func checkedInToday(memberId: String) async throws -> Bool {
    let data = try await db.request(
      "/rest/v1/attendances?select=id&member_id=eq.\(memberId)&checked_in_date=eq.\(ECDate.today())&limit=1")
    return !(try decode([IdRow].self, data)).isEmpty
  }

  /// "Llegué al gym": la RPC valida membresía activa y una vez por día.
  static func checkIn() async throws {
    try await db.request("/rest/v1/rpc/member_check_in", method: "POST", body: [String: Any]())
  }

  /// La entrada que se registra sola al detectar el gimnasio.
  static func checkInByLocation() async throws {
    try await db.request("/rest/v1/rpc/member_check_in", method: "POST", body: ["p_source": "ubicacion"])
  }

  /// Punto, radio y preferencia del check-in por ubicación.
  static func checkInZone() async throws -> CheckInZone {
    let data = try await db.request("/rest/v1/rpc/my_checkin_zone", method: "POST", body: [String: Any]())
    return try decode(CheckInZone.self, data)
  }

  // MARK: - WOD

  /// La planificación de hoy del programa activo (como useDayWod).
  static func todayWod() async throws -> DayWod? {
    struct ProgramType: Decodable {
      let id: String
      let is_active: Bool?
    }
    let typesData = try await db.request("/rest/v1/program_types?select=id,is_active,sort_order&order=sort_order")
    let types = try decode([ProgramType].self, typesData)
    guard let active = types.first(where: { $0.is_active == true }) ?? types.first else { return nil }

    let weekData = try await db.request(
      "/rest/v1/weekly_programs?select=id&type_id=eq.\(active.id)&week_start=eq.\(ECDate.monday())&limit=1")
    guard let week = try decode([IdRow].self, weekData).first else { return nil }

    let dayData = try await db.request(
      "/rest/v1/daily_workouts?select=*&program_id=eq.\(week.id)&day_of_week=eq.\(ECDate.dayOfWeek())&limit=1")
    guard let rows = try? JSONSerialization.jsonObject(with: dayData) as? [[String: Any]], let row = rows.first else {
      return nil
    }
    return WodText.dayWod(from: row)
  }

  /// Un resultado por día: si ya existe se corrige (como sendWodResult). Las
  /// partes (`parts`) y las notas que puso en el iPhone no se tocan.
  static func saveWodResult(memberId: String, date: String, score s: WodScore, heart: HeartSummary?) async throws {
    let cappedTime = s.type == .time && s.capped
    var body: [String: Any] = [
      "member_id": memberId,
      "workout_date": date,
      "score_type": s.type.rawValue,
      "time_seconds": nullable(s.type == .time && !s.capped ? s.timeSeconds : nil),
      "capped": cappedTime,
      "rounds": nullable(s.type == .rounds ? s.rounds : nil),
      "reps": nullable(s.type == .rounds || s.type == .reps || cappedTime ? s.reps : nil),
      "load_kg": nullable(s.type == .load ? s.loadKg : nil),
      "rx": s.rx,
    ]
    addHeart(heart, to: &body)
    try await writeWithHeartFallback(
      "/rest/v1/wod_results?on_conflict=member_id,workout_date", body: body,
      prefer: "resolution=merge-duplicates,return=minimal")
  }

  // MARK: - Fuerza

  static func strengthData(memberId: String) async throws -> StrengthData {
    async let exercisesReq = db.request(
      "/rest/v1/exercises?select=id,name,muscle_group&or=(is_global.eq.true,member_id.eq.\(memberId))&order=name")
    async let routinesReq = db.request(
      "/rest/v1/routines?select=id,name,routine_exercises(exercise_id,position,target_sets,target_reps)&member_id=eq.\(memberId)&order=created_at.desc"
    )
    async let sessionsReq = db.request(
      "/rest/v1/workout_sessions?select=session_date,workout_sets(exercise_id,set_number,weight_kg,reps)&member_id=eq.\(memberId)&order=session_date.desc,created_at.desc&limit=30"
    )

    struct PastSession: Decodable {
      let session_date: String
      let workout_sets: [PastSet]
    }
    let exercises = try decode([Exercise].self, try await exercisesReq)
    let routines = try decode([Routine].self, try await routinesReq)
    let sessions = try decode([PastSession].self, try await sessionsReq)

    var lastSets: [String: [PastSet]] = [:]
    var recent: [String] = []
    for session in sessions {
      let byExercise = Dictionary(grouping: session.workout_sets, by: { $0.exercise_id })
      for (exerciseId, sets) in byExercise where lastSets[exerciseId] == nil {
        lastSets[exerciseId] = sets.sorted { $0.set_number < $1.set_number }
      }
      for set in session.workout_sets.sorted(by: { $0.set_number < $1.set_number })
      where !recent.contains(set.exercise_id) {
        recent.append(set.exercise_id)
      }
    }
    return StrengthData(exercises: exercises, routines: routines, lastSets: lastSets, recent: recent)
  }

  /// Sesión + series (como sendSession). Sin series no queda una sesión vacía.
  static func saveStrength(memberId: String, userId: String, date: String, sets: [LoggedSet], heart: HeartSummary?)
    async throws
  {
    var counters: [String: Int] = [:]
    var rows: [[String: Any]] = []
    for set in sets where set.reps > 0 {
      let number = (counters[set.exerciseId] ?? 0) + 1
      counters[set.exerciseId] = number
      rows.append([
        "exercise_id": set.exerciseId,
        "set_number": number,
        "weight_kg": (max(0, set.weightKg) * 100).rounded() / 100,
        "reps": set.reps,
      ])
    }
    guard !rows.isEmpty else {
      throw APIError.server(status: 0, message: "Agrega al menos una serie con repeticiones.")
    }

    var session: [String: Any] = [
      "member_id": memberId,
      "session_date": date,
      "notes": NSNull(),
      "created_by": userId,
    ]
    addHeart(heart, to: &session)
    let data = try await writeWithHeartFallback(
      "/rest/v1/workout_sessions?select=id", body: session, prefer: "return=representation")
    guard let sessionId = try decode([IdRow].self, data).first?.id else {
      throw APIError.server(status: 0, message: "No se pudo crear la sesión.")
    }

    let withSession = rows.map { row -> [String: Any] in
      var r = row
      r["session_id"] = sessionId
      return r
    }
    do {
      try await db.request("/rest/v1/workout_sets", method: "POST", body: withSession, prefer: "return=minimal")
    } catch {
      _ = try? await db.request("/rest/v1/workout_sessions?id=eq.\(sessionId)", method: "DELETE")
      throw error
    }
  }

  // MARK: - Carreras

  /// Guarda una carrera. Reintentar no la duplica (external_id). Devuelve los
  /// retos que cumplió.
  static func saveRun(_ run: RunPayload) async throws -> [String] {
    let iso = ISO8601DateFormatter()
    let body: [String: Any] = [
      "p_external_id": "watch:\(run.id)",
      "p_sport": run.sport.rawValue,
      "p_started_at": iso.string(from: run.startedAt),
      "p_duration_seconds": run.seconds,
      "p_distance_m": run.meters,
      "p_elevation_m": nullable(run.elevation > 0 ? run.elevation : nil),
      "p_calories": nullable(run.heart?.kcal),
      "p_route_polyline": nullable(run.route),
      "p_avg_hr": nullable(run.heart?.avgHR),
      "p_max_hr": nullable(run.heart?.maxHR),
      "p_km_splits": nullable(run.splits.isEmpty ? nil : run.splits),
    ]
    let data = try await db.request("/rest/v1/rpc/log_recorded_activity", method: "POST", body: body)
    let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    return json?["completed"] as? [String] ?? []
  }

  // MARK: - Clase por secciones

  /// Guarda la clase (wod_sessions). Reintentar no la duplica (external_id).
  static func saveClass(memberId: String, _ c: ClassPayload) async throws {
    let iso = ISO8601DateFormatter()
    let hasSeries = c.series.contains { $0 != nil }
    let body: [String: Any] = [
      "member_id": memberId,
      "workout_date": c.date,
      "external_id": "watch:\(c.id)",
      "source": "watch",
      "started_at": iso.string(from: c.startedAt),
      "ended_at": iso.string(from: max(c.endedAt, c.startedAt)),
      "duration_seconds": c.seconds,
      "avg_hr": nullable(c.heart?.avgHR),
      "max_hr": nullable(c.heart?.maxHR),
      "kcal": nullable(c.heart?.kcal),
      "hr_source": c.heart?.avgHR != nil ? "watch" : NSNull(),
      "splits": c.splits.map(\.json),
      "hr_series": hasSeries ? c.series.map { nullable($0) } : NSNull(),
      "updated_at": iso.string(from: Date()),
    ]
    try await db.request(
      "/rest/v1/wod_sessions?on_conflict=member_id,external_id", method: "POST", body: body,
      prefer: "resolution=merge-duplicates,return=minimal")
  }

  // MARK: - Frecuencia cardíaca

  private static func addHeart(_ heart: HeartSummary?, to body: inout [String: Any]) {
    guard let heart, !heart.isEmpty else { return }
    body["avg_hr"] = nullable(heart.avgHR)
    body["max_hr"] = nullable(heart.maxHR)
    body["kcal"] = nullable(heart.kcal)
  }

  /// Si la base todavía no tiene las columnas de pulso (migración pendiente),
  /// guarda igual sin ellas en vez de perder el resultado.
  @discardableResult
  private static func writeWithHeartFallback(_ path: String, body: [String: Any], prefer: String) async throws -> Data {
    do {
      return try await db.request(path, method: "POST", body: body, prefer: prefer)
    } catch APIError.server(let status, let message)
      where status == 400 && body["avg_hr"] != nil
      && (message.contains("avg_hr") || message.contains("max_hr") || message.contains("kcal"))
    {
      var clean = body
      clean.removeValue(forKey: "avg_hr")
      clean.removeValue(forKey: "max_hr")
      clean.removeValue(forKey: "kcal")
      return try await db.request(path, method: "POST", body: clean, prefer: prefer)
    }
  }
}
