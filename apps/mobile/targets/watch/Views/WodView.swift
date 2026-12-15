import SwiftUI

/// El WOD de hoy por secciones, con atajo al cronómetro de cada parte.
struct WodView: View {
  @EnvironmentObject private var model: AppModel
  @EnvironmentObject private var router: Router
  @EnvironmentObject private var cls: ClassManager

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        if let wod = model.wod {
          Button {
            router.path.append(.classSession)
          } label: {
            Label(cls.phase == .idle ? "Empezar clase" : "Volver a la clase", systemImage: "stopwatch.fill")
              .frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .tint(IronFit.accent)
          ForEach(wod.sections) { section in
            sectionView(section)
          }
          Button {
            router.path.append(.result(ResultDraft(type: WodText.guessScore(wod.main))))
          } label: {
            Label("Anotar resultado", systemImage: "square.and.pencil")
              .frame(maxWidth: .infinity)
          }
          .buttonStyle(.borderedProminent)
          .tint(IronFit.accent)
        } else {
          Text("Hoy no hay planificación publicada.")
            .font(.footnote)
            .foregroundStyle(IronFit.mute)
        }
      }
    }
    .navigationTitle("WOD")
  }

  private func sectionView(_ section: WodSection) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      if !section.title.isEmpty {
        Text(section.title.uppercased())
          .font(.caption.weight(.heavy))
          .foregroundStyle(section.scored ? IronFit.accent : IronFit.mute)
      }
      ForEach(Array(section.lines.enumerated()), id: \.offset) { _, line in
        Text(line)
          .font(.footnote)
          .fixedSize(horizontal: false, vertical: true)
      }
      if section.scored, let hint = WodText.timerHint(section) {
        Button {
          var plan = TimerPlan.defaults(hint.kind)
          if hint.kind != .tabata { plan.minutes = hint.minutes }
          router.path.append(.timers(plan))
        } label: {
          Label("\(hint.kind.title) \(hint.minutes > 0 && hint.kind != .tabata ? "\(hint.minutes)'" : "")", systemImage: "timer")
            .font(.footnote)
        }
        .padding(.top, 2)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
