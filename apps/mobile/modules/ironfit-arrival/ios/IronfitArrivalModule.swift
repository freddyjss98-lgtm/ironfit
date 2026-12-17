import CoreLocation
import ExpoModulesCore
import UserNotifications

/// La misma en src/features/checkin/arrival.ts y targets/watch/Core/ArrivalNotice.swift.
private let arrivalId = "gym-arrival"

/// Aviso "¿Llegaste al Iron?" al entrar en la zona del gimnasio.
///
/// Es una notificación local con disparador de ubicación: la vigila iOS, no la
/// app, así que basta el permiso "mientras se usa la app" y no gasta batería.
/// expo-notifications no deja programar este disparador desde JavaScript; por
/// eso existe este módulo. El toque sí llega por expo-notifications.
public class IronfitArrivalModule: Module {
  public func definition() -> ModuleDefinition {
    Name("IronfitArrival")

    /// Deja el aviso puesto. Si ya está igual, no lo toca.
    AsyncFunction("arm") { (options: ArrivalOptions) async throws in
      let center = UNUserNotificationCenter.current()
      let pending = await center.pendingNotificationRequests()
      if let current = pending.first(where: { $0.identifier == arrivalId }), options.matches(current) {
        return
      }

      let region = CLCircularRegion(
        center: CLLocationCoordinate2D(latitude: options.latitude, longitude: options.longitude),
        radius: options.radius,
        identifier: arrivalId)
      region.notifyOnEntry = true
      region.notifyOnExit = false

      let content = UNMutableNotificationContent()
      content.title = options.title
      content.body = options.body
      content.sound = .default
      // Lo lee la app al tocar el aviso (data.screen).
      content.userInfo = ["screen": "llegue"]

      // Sale una vez y se borra: la app lo vuelve a poner otro día (syncArrival),
      // así no llega cada vez que alguien entra y sale del gym.
      let trigger = UNLocationNotificationTrigger(region: region, repeats: false)
      try await center.add(UNNotificationRequest(identifier: arrivalId, content: content, trigger: trigger))
    }

    AsyncFunction("disarm") { () in
      let center = UNUserNotificationCenter.current()
      center.removePendingNotificationRequests(withIdentifiers: [arrivalId])
      center.removeDeliveredNotifications(withIdentifiers: [arrivalId])
    }

    /// Quita el aviso del centro de notificaciones (ya se registró la entrada).
    AsyncFunction("dismiss") { () in
      UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [arrivalId])
    }
  }
}

struct ArrivalOptions: Record {
  @Field var latitude: Double = 0
  @Field var longitude: Double = 0
  @Field var radius: Double = 100
  @Field var title: String = ""
  @Field var body: String = ""

  func matches(_ request: UNNotificationRequest) -> Bool {
    guard let trigger = request.trigger as? UNLocationNotificationTrigger,
      !trigger.repeats,
      let region = trigger.region as? CLCircularRegion
    else { return false }
    return abs(region.center.latitude - latitude) < 0.000001
      && abs(region.center.longitude - longitude) < 0.000001
      && region.radius == radius
      && request.content.title == title
      && request.content.body == body
  }
}
