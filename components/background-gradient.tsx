export function BackgroundGradient() {
  return (
    <div className="fixed inset-0 z-0 bg-sidebar">
      <div
        className="absolute inset-0 opacity-40 dark:opacity-0"
        style={{
          backgroundImage:
            "radial-gradient(closest-corner at 120px 36px, rgba(255, 255, 255, 0.8), rgba(255, 255, 255, 0)), linear-gradient(rgb(248, 248, 248) 15%, rgb(218, 218, 218))",
        }}
      />
      <div
        className="absolute inset-0 opacity-0 dark:opacity-40"
        style={{
          backgroundImage:
            "radial-gradient(closest-corner at 120px 36px, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.02)), linear-gradient(rgb(38, 38, 38) 15%, rgb(4, 4, 4))",
        }}
      />
      <div className="bg-noise absolute inset-0" />
      <div className="absolute inset-0 hidden bg-black/40 dark:block" />
    </div>
  )
}
