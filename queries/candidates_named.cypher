// One query, four kinds of evidence, fused by rank (reciprocal rank fusion):
//   meaning (vector search over the description), words (full-text over the description),
//   spelling (fuzzy full-text over the name), place (distance from the last-seen point).
// Every channel is filtered by sex and by estimated age (shelter staff estimate age, so a tolerance is used).
CALL () {
  MATCH (s:Shelter)
  SEARCH s IN (VECTOR INDEX shelter_vec FOR $v WHERE s.sex = $sex LIMIT $k) SCORE AS sc
  WHERE abs(s.age - $age) <= $age_tol
  WITH s ORDER BY sc DESC, s.sid WITH collect(s) AS xs UNWIND range(0, size(xs) - 1) AS i
  RETURN xs[i] AS s, 'meaning' AS channel, i + 1 AS rank
  UNION ALL
  MATCH (s:Shelter)
  SEARCH s IN (FULLTEXT INDEX shelter_desc FOR $desc_q LIMIT $k) SCORE AS sc
  WHERE s.sex = $sex AND abs(s.age - $age) <= $age_tol
  WITH s ORDER BY sc DESC, s.sid WITH collect(s) AS xs UNWIND range(0, size(xs) - 1) AS i
  RETURN xs[i] AS s, 'words' AS channel, i + 1 AS rank
  UNION ALL
  MATCH (s:Shelter)
  SEARCH s IN (FULLTEXT INDEX shelter_name FOR $name_q LIMIT $k) SCORE AS sc
  WHERE s.sex = $sex AND abs(s.age - $age) <= $age_tol
  WITH s ORDER BY sc DESC, s.sid WITH collect(s) AS xs UNWIND range(0, size(xs) - 1) AS i
  RETURN xs[i] AS s, 'spelling' AS channel, i + 1 AS rank
  UNION ALL
  MATCH (s:Shelter)
  WHERE point.distance(s.loc, point({x: $x, y: $y})) < $radius AND s.sex = $sex AND abs(s.age - $age) <= $age_tol
  WITH s, point.distance(s.loc, point({x: $x, y: $y})) AS d ORDER BY d, s.sid LIMIT $k
  WITH collect(s) AS xs UNWIND range(0, size(xs) - 1) AS i
  RETURN xs[i] AS s, 'place' AS channel, i + 1 AS rank
}
WITH s, sum(1.0 / (60 + rank)) AS rrf, collect(channel + '#' + toString(rank)) AS why
ORDER BY rrf DESC, s.sid LIMIT $top
RETURN s.sid AS sid, rrf, why, point.distance(s.loc, point({x: $x, y: $y})) AS metres
