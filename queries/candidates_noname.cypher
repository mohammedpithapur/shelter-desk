// One query, three kinds of evidence (meaning, words, place), fused by rank, filtered by sex and estimated age.
// Same as candidates_named.cypher without the spelling channel (the person's name is unknown).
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
  WHERE point.distance(s.loc, point({x: $x, y: $y})) < $radius AND s.sex = $sex AND abs(s.age - $age) <= $age_tol
  WITH s, point.distance(s.loc, point({x: $x, y: $y})) AS d ORDER BY d, s.sid LIMIT $k
  WITH collect(s) AS xs UNWIND range(0, size(xs) - 1) AS i
  RETURN xs[i] AS s, 'place' AS channel, i + 1 AS rank
}
WITH s, sum(1.0 / (60 + rank)) AS rrf, collect(channel + '#' + toString(rank)) AS why
ORDER BY rrf DESC, s.sid LIMIT $top
RETURN s.sid AS sid, rrf, why, point.distance(s.loc, point({x: $x, y: $y})) AS metres
