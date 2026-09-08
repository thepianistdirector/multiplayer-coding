ALTER POLICY messages_live_thread ON public.messages TO PUBLIC;
ALTER POLICY notifications_live_reply ON public.notifications TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.live_thread_root(text,text,text),public.readable_reply_notification(text) TO PUBLIC;
