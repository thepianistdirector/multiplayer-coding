import { describe, expect, it } from 'vitest';
import { validateProjectImageBytes } from '../src/project-media.js';
describe('ordinary real still-image format acceptance',()=>{
 it('accepts a real128pixel webp fixture',()=>{const bytes=Uint8Array.from(Buffer.from('UklGRmgAAABXRUJQVlA4IFwAAACwBgCdASqAAIAAPpFIoUylpCMiIIgAsBIJaW7hdJlwAAE9tiLxBUc9sReIKjntiLxBUc9sReIKjntiLxBNgAD+/mSn//7FnLYF4///ucD/ucD/ucD+NVxYAAAAAA==','base64'));expect(validateProjectImageBytes(bytes,'image/webp')).toBe('image/webp');});
 it('accepts a real128pixel jpg fixture',()=>{const bytes=Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYxLjMuMTAwAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAE0AAQEAAAAAAAAAAAAAAAAAAAAGAQEBAQAAAAAAAAAAAAAAAAAABgcQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCACAAIADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCLASjfwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH/2Q==','base64'));expect(validateProjectImageBytes(bytes,'image/jpeg')).toBe('image/jpeg');});
});
