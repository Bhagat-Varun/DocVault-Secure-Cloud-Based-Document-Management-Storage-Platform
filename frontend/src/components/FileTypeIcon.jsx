import {
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
} from 'lucide-react'
import { describeFile } from '../lib/fileFormats'

const ICONS = {
  image: FileImage,
  xlsx: FileSpreadsheet,
  pptx: Presentation,
  audio: FileAudio,
  video: FileVideo,
  code: FileCode2,
  data: FileCode2,
  text: FileText,
  markup: FileText,
  csv: FileSpreadsheet,
}

const TONES = {
  pdf: 'red',
  docx: 'blue',
  xlsx: 'green',
  pptx: 'orange',
  image: 'violet',
  audio: 'pink',
  video: 'indigo',
  code: 'slate',
  data: 'teal',
  csv: 'green',
  markup: 'gray',
  text: 'gray',
  unknown: 'gray',
}

/**
 * Colour-coded file glyph used in lists, cards and the preview header.
 * The tint is what tells a PDF from a DOCX at a glance, not the pictogram.
 */
export default function FileTypeIcon({ doc, size = 15, className = '', ...rest }) {
  const format = describeFile(doc)
  const Icon = ICONS[format.family] || FileText
  const tone = TONES[format.family] || 'gray'
  return (
    <Icon
      size={size}
      strokeWidth={1.75}
      className={`ft-icon ft-${tone} ${className}`.trim()}
      {...rest}
    />
  )
}
