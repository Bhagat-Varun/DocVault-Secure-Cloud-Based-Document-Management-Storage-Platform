import { CheckCircle2 } from 'lucide-react'

export default function Toast({ message }) {
  return (
    <div className="toast fade-up">
      <CheckCircle2 size={15} />
      <span>{message}</span>
    </div>
  )
}
