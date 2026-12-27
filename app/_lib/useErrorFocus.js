'use client';
// When a form reports an error, move focus to the first field marked
// invalid, or to the error message itself when no single field is at fault.
// Screen-reader and keyboard users land on the problem instead of having to
// hunt for it. Returns a ref for the error message element.
import { useEffect, useRef } from 'react';

export function useErrorFocus(error) {
  const ref = useRef(null);
  useEffect(() => {
    if (!error || !ref.current) return;
    const scope = ref.current.closest('form') || ref.current.parentElement;
    const bad = scope ? scope.querySelector('[aria-invalid="true"]') : null;
    (bad || ref.current).focus();
  }, [error]);
  return ref;
}
