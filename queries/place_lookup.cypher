// Find a landmark mentioned in free text ("found near the station").
MATCH (p:Place)
SEARCH p IN (FULLTEXT INDEX place_name FOR $q LIMIT 1) SCORE AS sc
RETURN p.name AS name, p.loc.x AS x, p.loc.y AS y, sc
