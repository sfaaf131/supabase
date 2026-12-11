update public.crops set emoji = case name
  when 'Poroto' then '🥜' when 'Garbanzo' then '🌰' when 'Lenteja' then '🍲'
  when 'Poroto verde' then '🌱' when 'Arveja' then '🌱' when 'Haba' then '🌱'
  when 'Betarraga' then '💜' when 'Pimentón' then '🌶️' else emoji end
where name in ('Poroto','Garbanzo','Lenteja','Poroto verde','Arveja','Haba','Betarraga','Pimentón');
