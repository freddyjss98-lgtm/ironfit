import Foundation
import UserNotifications

/// Aviso "¿Llegaste al Iron?". Lo programa el iPhone (modules/ironfit-arrival)
/// y, con el iPhone bloqueado, iOS lo muestra aquí. Tocarlo abre la app del
/// reloj y cuenta como llegada, sin esperar al GPS.
final class ArrivalNotice: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ArrivalNotice()

  /// Se llama en el hilo principal.
  var onArrive: (() -> Void)?
  private var tappedAt: Date?

  func activate() {
    UNUserNotificationCenter.current().delegate = self
  }

  /// Tocó el aviso hace poco y todavía no se registra la entrada.
  var isRecent: Bool {
    guard let tappedAt else { return false }
    return Date().timeIntervalSince(tappedAt) < 300
  }

  func clear() { tappedAt = nil }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let notification = response.notification
    // Pasada una hora, tocar el aviso ya no prueba que siga en el gimnasio.
    if notification.request.identifier == "gym-arrival", Date().timeIntervalSince(notification.date) < 3600 {
      DispatchQueue.main.async { [weak self] in
        self?.tappedAt = Date()
        self?.onArrive?()
      }
    }
    completionHandler()
  }
}
