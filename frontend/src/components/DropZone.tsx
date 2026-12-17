import { useState } from 'react';
import type { DragEvent } from 'react';
import { Upload } from 'lucide-react';
import { Icon } from './Icon';

/**
 * Drop target and file-picker trigger. A real <button>, so it is keyboard operable (Enter/Space
 * open the picker). The <input type="file"> itself lives in the page.
 */
export function DropZone({ onChoose, onDropFile }: { onChoose: () => void; onDropFile: (file: File) => void }) {
  const [over, setOver] = useState(false);

  const onDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setOver(true);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) onDropFile(file);
  };

  return (
    <button
      type="button"
      className={['dropzone', over && 'is-over'].filter(Boolean).join(' ')}
      onClick={onChoose}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      data-testid="dropzone"
    >
      <Icon icon={Upload} size={20} className="dropzone__icon" />
      <span className="dropzone__title">
        <span className="hide-phone">Drop your ID here</span>
        <span className="show-phone">Choose your ID</span>
      </span>
      <span className="dropzone__hint">
        <span className="hide-phone">or choose a file · JPEG or PNG</span>
        <span className="show-phone">Photo or file · JPEG or PNG</span>
      </span>
    </button>
  );
}
