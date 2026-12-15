import CoreLocation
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

    /// Abre Iron Fit en el reloj y empieza una clase por secciones
    /// (ClassManager.startFromPhone). Igual que startRun, pero en interior.
    AsyncFunction("startClass") { (promise: Promise) in
      guard HKHealthStore.isHealthDataAvailable() else {
        promise.resolve(false)
        return
      }
      let configuration = HKWorkoutConfiguration()
      configuration.activityType = .crossTraining
      configuration.locationType = .indoor
      let health = self.health
      health.requestAuthorization(toShare: [HKObjectType.workoutType()], read: []) { _, _ in
        health.startWatchApp(with: configuration) { started, _ in
          promise.resolve(started)
        }
      }
    }

    /// Pulso y calorías activas que la app Salud tiene entre dos momentos (ms):
    /// sirve para clases cronometradas en el celular con otro reloj (Cubitt,
    /// Garmin…) que escribe en Salud. Si el socio no dio permiso, Salud
    /// devuelve vacío sin avisar.
    AsyncFunction("healthSamples") { (fromMs: Double, toMs: Double, promise: Promise) in
      guard HKHealthStore.isHealthDataAvailable() else {
        promise.resolve(["hr": [], "kcal": []])
        return
      }
      let heart = HKQuantityType(.heartRate)
      let energy = HKQuantityType(.activeEnergyBurned)
      let health = self.health
      health.requestAuthorization(toShare: [], read: [heart, energy]) { _, _ in
        let start = Date(timeIntervalSince1970: fromMs / 1000)
        let end = Date(timeIntervalSince1970: toMs / 1000)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
        let byDate = [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)]
        let bpm = HKUnit.count().unitDivided(by: .minute())

        // Una consulta después de la otra: sin estado compartido entre hilos.
        health.execute(
          HKSampleQuery(sampleType: heart, predicate: predicate, limit: 20000, sortDescriptors: byDate) { _, beats, _ in
            let hr: [[Double]] = (beats as? [HKQuantitySample] ?? []).map {
              [$0.startDate.timeIntervalSince1970 * 1000, $0.quantity.doubleValue(for: bpm)]
            }
            health.execute(
              HKSampleQuery(sampleType: energy, predicate: predicate, limit: 20000, sortDescriptors: byDate) {
                _, burned, _ in
                let kcal: [[Double]] = (burned as? [HKQuantitySample] ?? []).map {
                  let mid = $0.startDate.addingTimeInterval($0.endDate.timeIntervalSince($0.startDate) / 2)
                  return [mid.timeIntervalSince1970 * 1000, $0.quantity.doubleValue(for: .kilocalorie())]
                }
                promise.resolve(["hr": hr, "kcal": kcal])
              })
          })
      }
    }

    /// Entrenamientos que la app Salud tiene entre dos momentos (ms), de
    /// cualquier app o reloj (Garmin Connect, Cubitt, Huawei Health…). El
    /// iPhone descarta los de Iron Fit por `bundleId`. Sin permiso, Salud
    /// devuelve la lista vacía sin avisar.
    AsyncFunction("healthWorkouts") { (fromMs: Double, toMs: Double, promise: Promise) in
      guard HKHealthStore.isHealthDataAvailable() else {
        promise.resolve([])
        return
      }
      let health = self.health
      health.requestAuthorization(toShare: [], read: IronfitWatchModule.importTypes) { _, _ in
        let start = Date(timeIntervalSince1970: fromMs / 1000)
        let end = Date(timeIntervalSince1970: toMs / 1000)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
        let newest = [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)]
        health.execute(
          HKSampleQuery(sampleType: HKObjectType.workoutType(), predicate: predicate, limit: 200, sortDescriptors: newest) {
            _, samples, _ in
            promise.resolve((samples as? [HKWorkout] ?? []).map(IronfitWatchModule.workoutRow))
          })
      }
    }

    /// Recorrido GPS de un entrenamiento de Salud: `[[lat, lng, alt, ms], …]`.
    /// Vacío si no tiene ruta (en la piscina, en el gym) o la app que lo grabó
    /// no la compartió.
    AsyncFunction("healthWorkoutRoute") { (id: String, promise: Promise) in
      guard HKHealthStore.isHealthDataAvailable(), let uuid = UUID(uuidString: id) else {
        promise.resolve([])
        return
      }
      let health = self.health
      health.execute(
        HKSampleQuery(
          sampleType: HKObjectType.workoutType(), predicate: HKQuery.predicateForObject(with: uuid), limit: 1,
          sortDescriptors: nil
        ) { _, found, _ in
          guard let workout = found?.first as? HKWorkout else {
            promise.resolve([])
            return
          }
          health.execute(
            HKSampleQuery(
              sampleType: HKSeriesType.workoutRoute(), predicate: HKQuery.predicateForObjects(from: workout),
              limit: 1, sortDescriptors: nil
            ) { _, routes, _ in
              guard let route = routes?.first as? HKWorkoutRoute else {
                promise.resolve([])
                return
              }
              // Salud entrega los puntos por tandas, una detrás de otra.
              let collected = RoutePoints()
              health.execute(
                HKWorkoutRouteQuery(route: route) { query, locations, done, error in
                  guard !collected.finished else { return }
                  for l in locations ?? [] {
                    collected.points.append([
                      l.coordinate.latitude, l.coordinate.longitude, l.altitude,
                      l.timestamp.timeIntervalSince1970 * 1000,
                    ])
                  }
                  if done || error != nil {
                    collected.finished = true
                    if error != nil { health.stop(query) }
                    promise.resolve(collected.thinned(max: 20000))
                  }
                })
            })
        })
    }

    /// Pregunta al reloj cómo va la carrera (`{kind: "run"}`, RunManager.liveState)
    /// o la clase (`{kind: "class"}`, ClassManager.liveState). null si el reloj
    /// no está cerca o su app no está abierta.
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

extension IronfitWatchModule {
  /// Lo que se lee de Salud para importar entrenamientos de otros relojes.
  fileprivate static let importTypes: Set<HKObjectType> = [
    HKObjectType.workoutType(),
    HKSeriesType.workoutRoute(),
    HKQuantityType(.heartRate),
    HKQuantityType(.activeEnergyBurned),
    HKQuantityType(.distanceWalkingRunning),
    HKQuantityType(.distanceCycling),
    HKQuantityType(.distanceSwimming),
  ]

  /// Un entrenamiento de Salud con lo que la tabla `activities` sabe guardar.
  fileprivate static func workoutRow(_ w: HKWorkout) -> [String: Any] {
    let (sport, name) = sportOf(w.workoutActivityType)
    var row: [String: Any] = [
      "id": w.uuid.uuidString,
      "sport": sport,
      "name": name,
      "start": w.startDate.timeIntervalSince1970 * 1000,
      "end": w.endDate.timeIntervalSince1970 * 1000,
      "duration": w.duration,
      "sourceName": w.sourceRevision.source.name,
      "bundleId": w.sourceRevision.source.bundleIdentifier,
      "indoor": (w.metadata?[HKMetadataKeyIndoorWorkout] as? Bool) ?? false,
    ]
    if let device = w.device?.name ?? w.device?.model { row["device"] = device }
    let distances: [HKQuantityTypeIdentifier] = [.distanceWalkingRunning, .distanceCycling, .distanceSwimming]
    let meters =
      distances.compactMap { w.statistics(for: HKQuantityType($0))?.sumQuantity()?.doubleValue(for: .meter()) }.max()
      ?? w.totalDistance?.doubleValue(for: .meter())
    if let meters, meters > 0 { row["meters"] = meters }
    let kcal =
      w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
      ?? w.totalEnergyBurned?.doubleValue(for: .kilocalorie())
    if let kcal, kcal > 0 { row["kcal"] = kcal }
    let bpm = HKUnit.count().unitDivided(by: .minute())
    if let hr = w.statistics(for: HKQuantityType(.heartRate)) {
      if let avg = hr.averageQuantity()?.doubleValue(for: bpm) { row["avgHr"] = avg }
      if let max = hr.maximumQuantity()?.doubleValue(for: bpm) { row["maxHr"] = max }
    }
    if let up = w.metadata?[HKMetadataKeyElevationAscended] as? HKQuantity {
      row["elevation"] = up.doubleValue(for: .meter())
    }
    return row
  }

  /// Deporte de Iron Fit y nombre en español del tipo de entrenamiento.
  fileprivate static func sportOf(_ t: HKWorkoutActivityType) -> (String, String) {
    switch t {
    case .running: return ("run", "Correr")
    case .walking: return ("walk", "Caminar")
    case .hiking: return ("hike", "Montaña")
    case .cycling, .handCycling: return ("bike", "Bici")
    case .swimming: return ("swim", "Natación")
    case .functionalStrengthTraining: return ("other", "Fuerza funcional")
    case .traditionalStrengthTraining: return ("other", "Pesas")
    case .crossTraining: return ("other", "Entrenamiento cruzado")
    case .highIntensityIntervalTraining: return ("other", "HIIT")
    case .mixedCardio: return ("other", "Cardio")
    case .coreTraining: return ("other", "Core")
    case .elliptical: return ("other", "Elíptica")
    case .rowing: return ("other", "Remo")
    case .stairClimbing, .stairs: return ("other", "Escaleras")
    case .yoga: return ("other", "Yoga")
    case .pilates: return ("other", "Pilates")
    case .cardioDance, .socialDance: return ("other", "Baile")
    case .boxing, .kickboxing: return ("other", "Box")
    case .soccer: return ("other", "Fútbol")
    case .basketball: return ("other", "Básquet")
    case .volleyball: return ("other", "Vóley")
    case .tennis, .tableTennis: return ("other", "Tenis")
    case .jumpRope: return ("other", "Saltar la cuerda")
    default: return ("other", "Entrenamiento")
    }
  }
}

/// Puntos de una ruta de Salud mientras llegan. Las tandas llegan una a una,
/// en la cola de HealthKit: no hay dos hilos escribiendo a la vez.
private final class RoutePoints {
  var points: [[Double]] = []
  var finished = false

  /// Una de cada n, para no mandar decenas de miles de puntos a JavaScript.
  func thinned(max: Int) -> [[Double]] {
    guard points.count > max else { return points }
    let step = Int((Double(points.count) / Double(max)).rounded(.up))
    var out = stride(from: 0, to: points.count, by: step).map { points[$0] }
    if let last = points.last, out.last != last { out.append(last) }
    return out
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
