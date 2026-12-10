import CoreLocation
import Foundation

/// Una sola lectura de la ubicación, para saber si el reloj está en el
/// gimnasio. Con el iPhone cerca, watchOS usa su GPS.
@MainActor
final class GymLocation: NSObject {
  private let manager = CLLocationManager()
  private var waiting: CheckedContinuation<CLLocation?, Never>?
  private var request = 0

  /// `nil` si no hay permiso o no se encontró a tiempo.
  func current() async -> CLLocation? {
    guard waiting == nil else { return nil }
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
    request += 1
    let id = request
    Task { [weak self] in
      try? await Task.sleep(for: .seconds(20))
      guard let self, self.request == id else { return }
      self.finish(nil)
    }
    return await withCheckedContinuation { continuation in
      waiting = continuation
      start()
    }
  }

  private func start() {
    switch manager.authorizationStatus {
    case .notDetermined:
      // Solo se llega aquí si el socio ya prendió la opción en el iPhone.
      manager.requestWhenInUseAuthorization()
    case .authorizedWhenInUse, .authorizedAlways:
      manager.requestLocation()
    default:
      finish(nil)
    }
  }

  private func finish(_ location: CLLocation?) {
    waiting?.resume(returning: location)
    waiting = nil
  }
}

extension GymLocation: CLLocationManagerDelegate {
  nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    Task { @MainActor in
      // Respondió al permiso mientras se esperaba la ubicación.
      if self.waiting != nil { self.start() }
    }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    let last = locations.last
    Task { @MainActor in self.finish(last) }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    Task { @MainActor in self.finish(nil) }
  }
}
