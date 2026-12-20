import React from 'react';
import Sheet from './ui/Sheet.jsx';
import ImageUploader from './ImageUploader.jsx';
import { can } from '../../shared/permissions.js';

/** Home 'Add a photo': the Media page's own uploader (pick a photo, it becomes a picture slide) in a sheet. Same upload route, same slide form. */
export default function AddPhotoSheet({ open, onClose, caps, rec, onCreateSlide }) {
  return (
    <Sheet open={open} onClose={onClose} title="Add a photo">
      <div data-testid="add-photo-sheet" style={{ paddingBottom: '8px' }}>
        <ImageUploader rec={rec} canAdd={can(caps, 'slides.edit')} onSlideCreated={async (s) => { const c = await onCreateSlide(s); if (c) onClose(); return c; }} />
      </div>
    </Sheet>
  );
}
