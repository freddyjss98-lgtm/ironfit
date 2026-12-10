import ExpoModulesCore
import WatchConnectivity

/// Lado del iPhone de la conexión con el Apple Watch. El protocolo está
/// descrito en targets/watch/Core/PhoneLink.swift.
public class IronfitWatchModule: Module {
  private let delegate = WatchSessionDelegate()

  public func definition() -> ModuleDefinition {
    Name("IronfitWatch")

    Events("onChange")

    OnCreate {
      guard WCSession.isSupported() else { return }
      self.delegate.onChange = { [weak self] in
        self?.sendEvent("onChange", [:])
      }
      WCSession.default.delegate = self.delegate
      WCSession.default.activate()
    }

    /// Estado del reloj y lo último que contó la app del reloj.
    AsyncFunction("getState") { () -> [String: Any] in
      guard WCSession.isSupported() else {
        return ["supported": false]
      }
      let session = WCSession.default
      let activated = session.activationState == .activated
      return [
        "supported": true,
        "activated": activated,
        "paired": activated && session.isPaired,
        "installed": activated && session.isWatchAppInstalled,
        "watchContext": session.receivedApplicationContext,
      ]
    }

    /// Reemplaza el contexto que ve el reloj (le llega aunque la app del reloj
    /// esté cerrada; se entrega la próxima vez que se abra).
    AsyncFunction("updateContext") { (context: [String: Any]) in
      guard WCSession.isSupported(), WCSession.default.activationState == .activated else {
        throw WatchNotReadyException()
      }
      try WCSession.default.updateApplicationContext(context)
    }
  }
}

final class WatchNotReadyException: Exception {
  override var reason: String {
    "El Apple Watch no está listo."
  }
}

final class WatchSessionDelegate: NSObject, WCSessionDelegate {
  var onChange: (() -> Void)?

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    onChange?()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // Se cambió de reloj: hay que volver a activar para hablar con el nuevo.
    WCSession.default.activate()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    onChange?()
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    onChange?()
  }
}
