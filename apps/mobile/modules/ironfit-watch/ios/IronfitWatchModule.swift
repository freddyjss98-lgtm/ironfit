import ExpoModulesCore
import HealthKit
import WatchConnectivity

/// Lado del iPhone de la conexión con el Apple Watch. El protocolo está
/// descrito en targets/watch/Core/PhoneLink.swift.
public class IronfitWatchModule: Module {
  private let delegate = WatchSessionDelegate()
  private let health = HKHealthStore()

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

    /// Abre Iron Fit en el reloj y empieza a grabar (RunManager.startFromPhone).
    /// Devuelve false si el reloj no se pudo abrir. Si el reloj está apagado,
    /// el sistema puede no contestar nunca: el tope de espera lo pone el JS.
    AsyncFunction("startRun") { (sport: String, promise: Promise) in
      guard HKHealthStore.isHealthDataAvailable() else {
        promise.resolve(false)
        return
      }
      let configuration = HKWorkoutConfiguration()
      configuration.activityType = IronfitWatchModule.activityType(sport)
      configuration.locationType = .outdoor
      let health = self.health
      // El permiso es el mismo del reloj: si ya lo dio allá, no pregunta.
      health.requestAuthorization(toShare: [HKObjectType.workoutType()], read: []) { _, _ in
        health.startWatchApp(with: configuration) { started, _ in
          promise.resolve(started)
        }
      }
    }

    /// Pregunta al reloj cómo va la carrera (RunManager.liveState). null si el
    /// reloj no está cerca o su app no está abierta.
    AsyncFunction("getRun") { (message: [String: Any], promise: Promise) in
      guard WCSession.isSupported(), WCSession.default.activationState == .activated, WCSession.default.isReachable
      else {
        promise.resolve(nil)
        return
      }
      WCSession.default.sendMessage(
        message,
        replyHandler: { promise.resolve($0) },
        errorHandler: { _ in promise.resolve(nil) })
    }
  }
}

extension IronfitWatchModule {
  fileprivate static func activityType(_ sport: String) -> HKWorkoutActivityType {
    switch sport {
    case "run": return .running
    case "walk": return .walking
    case "hike": return .hiking
    case "bike": return .cycling
    default: return .other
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
