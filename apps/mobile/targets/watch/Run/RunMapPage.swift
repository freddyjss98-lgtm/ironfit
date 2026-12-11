import MapKit
import SwiftUI

/// El camino en vivo. Sin internet el mapa queda sin calles, pero la línea se
/// dibuja igual. No se puede arrastrar: deslizar cambia de página.
struct RunMapPage: View {
  @EnvironmentObject private var run: RunManager
  @State private var camera: MapCameraPosition = .automatic
  /// `true`: se ve todo el recorrido; `false`: sigue al corredor.
  @State private var whole = false

  private struct Segment: Identifiable {
    let id: Int
    let coordinates: [CLLocationCoordinate2D]
  }

  private var segments: [Segment] {
    run.track.segments(maxPoints: 500).enumerated().map { i, points in
      Segment(id: i, coordinates: points.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lng) })
    }
  }

  private var here: CLLocationCoordinate2D? {
    run.track.points.last.map { CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lng) }
  }

  var body: some View {
    Map(position: $camera, interactionModes: []) {
      ForEach(segments) { segment in
        MapPolyline(coordinates: segment.coordinates)
          .stroke(IronFit.accent, lineWidth: 5)
      }
      if let here {
        Annotation("", coordinate: here) {
          Circle()
            .fill(IronFit.accent)
            .stroke(.white, lineWidth: 2)
            .frame(width: 14, height: 14)
        }
      }
    }
    .ignoresSafeArea()
    .overlay(alignment: .bottomTrailing) {
      Button {
        whole.toggle()
        aim()
      } label: {
        Image(systemName: whole ? "location.fill" : "arrow.up.left.and.arrow.down.right")
          .padding(8)
          .background(.black.opacity(0.6), in: Circle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(whole ? "Seguirme" : "Ver todo el recorrido")
      .padding(6)
    }
    .overlay(alignment: .top) {
      if here == nil {
        GpsSignal(accuracy: run.accuracy)
          .padding(6)
          .background(.black.opacity(0.6), in: Capsule())
      }
    }
    .onChange(of: run.track.points.count, initial: true) { _, _ in aim() }
  }

  private func aim() {
    guard let here else { return }
    if whole, let rect = wholeRect {
      camera = .rect(rect)
    } else {
      camera = .camera(MapCamera(centerCoordinate: here, distance: 600))
    }
  }

  private var wholeRect: MKMapRect? {
    let points = run.track.points
    guard points.count >= 2 else { return nil }
    let rect = points.reduce(MKMapRect.null) { rect, point in
      let p = MKMapPoint(CLLocationCoordinate2D(latitude: point.lat, longitude: point.lng))
      return rect.union(MKMapRect(x: p.x, y: p.y, width: 1, height: 1))
    }
    // Aire alrededor, para que la línea no quede pegada al borde.
    return rect.insetBy(dx: -rect.width * 0.15 - 200, dy: -rect.height * 0.15 - 200)
  }
}
