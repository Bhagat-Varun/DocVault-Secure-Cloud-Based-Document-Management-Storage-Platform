export default function Logo({ size = 'md', dark = false, text = true, name = 'DocVault', className = '' }) {
  return (
    <span className={`logo logo-${size} ${dark ? 'logo-dark' : ''} ${className}`}>
      <span className="logo-mark" aria-hidden="true">
        <span className="logo-ring" />
      </span>
      {text && <span className="logo-text">{name}</span>}
    </span>
  )
}
