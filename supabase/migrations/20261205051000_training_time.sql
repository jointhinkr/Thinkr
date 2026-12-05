-- Dec 5, 2026 (Cami): training modules take less than a minute each, not ten minutes.
update public.portal_content
   set html = replace(html, 'Each one takes about ten minutes', 'Each one takes less than a minute'), updated_at = now()
 where slug = 'welcome' and html like '%Each one takes about ten minutes%';
