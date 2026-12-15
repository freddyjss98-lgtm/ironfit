import SwiftUI

struct RootView: View {
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var router: Router
  @EnvironmentObject private var workout: WorkoutManager
  @EnvironmentObject private var run: RunManager
  @EnvironmentObject private var cls: ClassManager

  var body: some View {
    NavigationStack(path: $router.path) {
      content
        .navigationDestination(for: Route.self) { route in
          destination(route)
        }
    }
    .onChange(of: router.path) { _, path in
      // Ninguna pantalla abierta usa el entrenamiento (p. ej. salió de Fuerza
      // con la flecha): se cierra para no dejar el sensor de pulso prendido.
      // La clase sigue aunque se salga de su pantalla (se vuelve desde el inicio).
      if workout.running, !run.isActive, !cls.isActive, !path.contains(where: { $0.usesWorkout }) {
        workout.discard()
      }
    }
  }

  @ViewBuilder private var content: some View {
    switch model.phase {
    case .loading:
      ProgressView()
    case .needsLink:
      LinkView()
    case .noMember:
      MessageView(
        icon: "person.crop.circle.badge.questionmark",
        text: "Tu cuenta no tiene ficha de socio. Pide en recepción que la vinculen.",
        retry: { await model.refresh() })
    case .error(let message):
      MessageView(icon: "wifi.exclamationmark", text: message, retry: { await model.refresh() })
    case .ready:
      HomeView()
    }
  }

  @ViewBuilder private func destination(_ route: Route) -> some View {
    switch route {
    case .wod:
      WodView()
    case .timers(let plan):
      TimerSetupView(initial: plan)
    case .timer(let plan):
      TimerRunView(plan: plan)
    case .result(let draft):
      ResultView(draft: draft)
    case .strength:
      StrengthStartView()
    case .strengthSession(let plan):
      StrengthSessionView(plan: plan)
    case .rest:
      RestView()
    case .run:
      RunScreen()
    case .classSession:
      ClassView()
    }
  }
}

/// Aviso a pantalla completa con botón de reintentar.
struct MessageView: View {
  let icon: String
  let text: String
  let retry: () async -> Void
  @State private var busy = false

  var body: some View {
    ScrollView {
      VStack(spacing: 10) {
        Image(systemName: icon)
          .font(.title2)
          .foregroundStyle(IronFit.accent)
        Text(text)
          .font(.footnote)
          .multilineTextAlignment(.center)
        Button {
          Task {
            busy = true
            await retry()
            busy = false
          }
        } label: {
          if busy { ProgressView() } else { Text("Reintentar") }
        }
        .disabled(busy)
      }
      .padding(.top, 6)
    }
  }
}

/// Sin sesión: se conecta solo cuando el socio abre la app del iPhone.
struct LinkView: View {
  @EnvironmentObject private var model: AppModel

  var body: some View {
    ScrollView {
      VStack(spacing: 10) {
        Image(systemName: "iphone.and.arrow.forward")
          .font(.title2)
          .foregroundStyle(IronFit.accent)
        if model.linking {
          ProgressView()
          Text("Conectando con tu iPhone…")
            .font(.footnote)
        } else {
          Text("Abre Iron Fit en tu iPhone con tu cuenta. El reloj se conecta solo.")
            .font(.footnote)
            .multilineTextAlignment(.center)
          Button("Ya la abrí") {
            Task { await model.refresh() }
          }
        }
      }
      .padding(.top, 6)
    }
    .navigationTitle("Iron Fit")
  }
}

/// Tarjeta oscura con borde redondeado (como las de la app).
struct Card<Content: View>: View {
  var tint: Color = IronFit.card
  @ViewBuilder var content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 4) { content }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(10)
      .background(tint, in: RoundedRectangle(cornerRadius: 14))
  }
}
