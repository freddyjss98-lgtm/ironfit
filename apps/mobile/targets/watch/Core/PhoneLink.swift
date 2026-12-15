import Foundation
import WatchConnectivity

/// Conversación con la app del iPhone por WatchConnectivity.
///
/// - iPhone → reloj (applicationContext): `{ kind: "link", userId, tokenHash, url, anonKey, t }`
///   o `{ kind: "logout", t }`.
/// - Reloj → iPhone (applicationContext): `{ linkedUserId, needsLink, t }`. El
///   iPhone lo lee al abrirse y solo genera un enlace nuevo cuando hace falta.
///
/// - iPhone → reloj (mensaje con respuesta): `{ kind: "run", id?, from }` mientras
///   mira en vivo una carrera del reloj; se responde con RunManager.liveState.
///   `{ kind: "class" }`: la clase por secciones (ClassManager.liveState).
///
/// Ver modules/ironfit-watch (lado del iPhone) y src/features/watch/watch-link.tsx.
final class PhoneLink: NSObject, WCSessionDelegate {
  static let shared = PhoneLink()

  /// Se llama en el hilo principal con cada contexto nuevo del iPhone.
  var onContext: (([String: Any]) -> Void)?

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// Último contexto recibido (sirve al abrir la app, aunque llegara antes).
  var lastContext: [String: Any] {
    guard WCSession.isSupported() else { return [:] }
    return WCSession.default.receivedApplicationContext
  }

  /// Le cuenta al iPhone si el reloj tiene sesión.
  func report(linkedUserId: String?, needsLink: Bool) {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
    var context: [String: Any] = ["needsLink": needsLink, "t": Date().timeIntervalSince1970]
    if let linkedUserId { context["linkedUserId"] = linkedUserId }
    try? WCSession.default.updateApplicationContext(context)
  }

  // MARK: - WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    let context = session.receivedApplicationContext
    DispatchQueue.main.async { [weak self] in
      if !context.isEmpty { self?.onContext?(context) }
    }
  }

  func session(
    _ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void
  ) {
    if message["kind"] as? String == "class" {
      DispatchQueue.main.async {
        MainActor.assumeIsolated { replyHandler(ClassManager.shared.liveState()) }
      }
      return
    }
    guard message["kind"] as? String == "run" else {
      replyHandler([:])
      return
    }
    let id = message["id"] as? String
    let from = (message["from"] as? NSNumber)?.intValue ?? 0
    DispatchQueue.main.async {
      MainActor.assumeIsolated { replyHandler(RunManager.shared.liveState(id: id, from: from)) }
    }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    DispatchQueue.main.async { [weak self] in
      self?.onContext?(applicationContext)
    }
  }
}
