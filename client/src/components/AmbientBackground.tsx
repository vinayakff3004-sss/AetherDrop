export function AmbientBackground() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#050507]">
      {/* Base obsidian radial vignette */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 0%, rgba(148, 163, 184, 0.06) 0%, rgba(9, 9, 11, 0.9) 55%, #050507 100%)',
        }}
      />

      {/* Slow-moving cool silver / icy indigo ambient orbs at 6-9% opacity */}
      <div
        className="ambient-orb-a absolute -top-40 -left-32 h-[540px] w-[540px] rounded-full blur-[120px]"
        style={{
          background:
            'radial-gradient(circle, rgba(148, 163, 184, 0.09) 0%, rgba(99, 102, 241, 0.05) 55%, transparent 75%)',
        }}
      />

      <div
        className="ambient-orb-b absolute -bottom-48 -right-32 h-[600px] w-[600px] rounded-full blur-[130px]"
        style={{
          background:
            'radial-gradient(circle, rgba(165, 180, 252, 0.07) 0%, rgba(100, 116, 139, 0.06) 50%, transparent 75%)',
        }}
      />

      {/* Subtle hairline grid overlay */}
      <div
        className="absolute inset-0 opacity-[0.025]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
          backgroundSize: '72px 72px',
        }}
      />
    </div>
  );
}
