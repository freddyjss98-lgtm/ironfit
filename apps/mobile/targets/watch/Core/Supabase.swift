import Foundation

/// Errores con el mensaje listo para mostrar.
enum APIError: LocalizedError {
  /// El reloj todavía no tiene sesión: hay que abrir la app del iPhone.
  case notLinked
  /// Sin internet (la petición ni siquiera llegó).
  case offline
  /// La sesión del reloj se cerró (se cerró sesión en el iPhone o se revocó).
  case sessionEnded
  /// Respuesta de error del servidor, con su status.
  case server(status: Int, message: String)

  var errorDescription: String? {
    switch self {
    case .notLinked: return "Abre Iron Fit en tu iPhone para conectar el reloj."
    case .offline: return "Sin conexión. Inténtalo cuando vuelva el internet."
    case .sessionEnded: return "Tu sesión terminó. Abre Iron Fit en tu iPhone."
    case .server(_, let message): return message
    }
  }
}

/// Sesión propia del reloj: se crea con un enlace de un solo uso que manda el
/// iPhone (/api/app/watch-link) y después se renueva sola, sin depender del
/// teléfono (sus tokens son independientes de los del iPhone).
struct AuthSession: Codable, Equatable {
  var accessToken: String
  var refreshToken: String
  var expiresAt: Date
  var userId: String
}

/// URL del proyecto y clave pública; las manda el iPhone junto con el enlace.
struct ServerConfig: Codable, Equatable {
  var url: String
  var anonKey: String
}

/// Cliente mínimo de Supabase (Auth + PostgREST) sobre URLSession.
actor Supabase {
  static let shared = Supabase()

  private static let sessionKey = "session"
  private static let configKey = "server"

  private var config: ServerConfig?
  private var session: AuthSession?
  private var refreshTask: Task<AuthSession, Error>?

  init() {
    if let data = Keychain.read(Self.configKey) {
      config = try? JSONDecoder().decode(ServerConfig.self, from: data)
    }
    if let data = Keychain.read(Self.sessionKey) {
      session = try? JSONDecoder().decode(AuthSession.self, from: data)
    }
  }

  var userId: String? { session?.userId }
  var isLinked: Bool { session != nil && config != nil }

  // MARK: - Sesión

  /// Canjea el enlace de un solo uso por una sesión nueva. Devuelve el user id.
  func link(tokenHash: String, server: ServerConfig) async throws -> String {
    config = server
    if let data = try? JSONEncoder().encode(server) { Keychain.write(Self.configKey, data) }
    let body = try JSONSerialization.data(withJSONObject: ["type": "email", "token_hash": tokenHash])
    do {
      let data = try await raw(path: "/auth/v1/verify", method: "POST", body: body, token: nil, prefer: nil)
      let new = try Self.decodeSession(data)
      store(new)
      return new.userId
    } catch let failure as HTTPFailure {
      throw APIError.server(status: failure.status, message: "El enlace con el iPhone venció. Abre Iron Fit en tu iPhone.")
    }
  }

  func signOut() {
    session = nil
    refreshTask?.cancel()
    refreshTask = nil
    Keychain.delete(Self.sessionKey)
  }

  private func store(_ new: AuthSession) {
    session = new
    if let data = try? JSONEncoder().encode(new) { Keychain.write(Self.sessionKey, data) }
  }

  private func validSession() async throws -> AuthSession {
    guard let current = session else { throw APIError.notLinked }
    if current.expiresAt.timeIntervalSinceNow > 60 { return current }
    return try await refresh()
  }

  private func refresh() async throws -> AuthSession {
    if let running = refreshTask { return try await running.value }
    guard let current = session else { throw APIError.notLinked }
    let body = try JSONSerialization.data(withJSONObject: ["refresh_token": current.refreshToken])
    let task = Task { () async throws -> AuthSession in
      let data = try await self.raw(
        path: "/auth/v1/token?grant_type=refresh_token", method: "POST", body: body, token: nil, prefer: nil)
      return try Self.decodeSession(data)
    }
    refreshTask = task
    defer { refreshTask = nil }
    do {
      let new = try await task.value
      store(new)
      return new
    } catch let failure as HTTPFailure {
      // 400/401/403: el refresh token ya no sirve (sesión cerrada o revocada).
      if failure.status >= 400 && failure.status < 500 {
        signOut()
        throw APIError.sessionEnded
      }
      throw APIError.server(status: failure.status, message: failure.message)
    }
  }

  // MARK: - Peticiones

  /// Petición autenticada a la API REST (`/rest/v1/...`). `body` es un objeto
  /// JSON (diccionario o arreglo; `NSNull()` para null).
  @discardableResult
  func request(_ path: String, method: String = "GET", body: Any? = nil, prefer: String? = nil) async throws -> Data {
    let payload: Data? = try body.map { try JSONSerialization.data(withJSONObject: $0) }
    var current = try await validSession()
    do {
      do {
        return try await raw(path: path, method: method, body: payload, token: current.accessToken, prefer: prefer)
      } catch let failure as HTTPFailure where failure.status == 401 {
        current = try await refresh()
        return try await raw(path: path, method: method, body: payload, token: current.accessToken, prefer: prefer)
      }
    } catch let failure as HTTPFailure {
      throw APIError.server(status: failure.status, message: failure.message)
    }
  }

  private struct HTTPFailure: Error {
    let status: Int
    let message: String
  }

  private func raw(path: String, method: String, body: Data?, token: String?, prefer: String?) async throws -> Data {
    guard let config else { throw APIError.notLinked }
    guard let url = URL(string: config.url + path) else {
      throw APIError.server(status: 0, message: "Dirección del servidor inválida.")
    }
    var req = URLRequest(url: url)
    req.httpMethod = method
    req.timeoutInterval = 20
    req.setValue(config.anonKey, forHTTPHeaderField: "apikey")
    if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    req.setValue("application/json", forHTTPHeaderField: "Accept")
    if body != nil { req.setValue("application/json", forHTTPHeaderField: "Content-Type") }
    if let prefer { req.setValue(prefer, forHTTPHeaderField: "Prefer") }
    req.httpBody = body

    let result: (Data, URLResponse)
    do {
      result = try await URLSession.shared.data(for: req)
    } catch {
      throw APIError.offline
    }
    let (data, response) = result
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      throw HTTPFailure(status: status, message: Self.errorMessage(data, status: status))
    }
    return data
  }

  // MARK: - JSON

  private struct SessionResponse: Decodable {
    struct User: Decodable { let id: String }
    let access_token: String
    let refresh_token: String
    let expires_in: Double?
    let expires_at: Double?
    let user: User
  }

  private static func decodeSession(_ data: Data) throws -> AuthSession {
    let r = try JSONDecoder().decode(SessionResponse.self, from: data)
    let expires: Date
    if let at = r.expires_at {
      expires = Date(timeIntervalSince1970: at)
    } else {
      expires = Date().addingTimeInterval(r.expires_in ?? 3600)
    }
    return AuthSession(accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: expires, userId: r.user.id)
  }

  /// Mensaje de error de PostgREST (`message`) o de Auth (`msg`, `error_description`).
  private static func errorMessage(_ data: Data, status: Int) -> String {
    if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
      for key in ["message", "msg", "error_description", "error"] {
        if let text = json[key] as? String, !text.isEmpty { return text }
      }
    }
    return "Error del servidor (\(status))."
  }
}
