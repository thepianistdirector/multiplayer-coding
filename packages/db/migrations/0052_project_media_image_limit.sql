-- Accept ordinary still-image uploads up to 3 MiB. Project, staging and actor
-- aggregate limits and the exact stored-byte check remain unchanged.
ALTER TABLE public.project_media
  DROP CONSTRAINT project_media_byte_size_check,
  ADD CONSTRAINT project_media_byte_size_check CHECK (byte_size BETWEEN 1 AND 3145728);
