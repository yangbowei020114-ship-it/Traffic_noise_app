var express = require('express');
var router = express.Router();
const { pool } = require('../database/db');
const turf = require('@turf/turf');


/* GET home page. */
router.get('/trydata', function (req, res, next) {
  pool.query('SELECT * FROM data', (err, rows) => {
    if (err) throw err;
    res.json(rows);
  });
});

router.get('/api/get_noice_time', (req, res) => {
  var time = req.query.time;
  const authHeader = req.headers.authorization;
  let userId = null;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    userId = authHeader.split(" ")[1]; // 提取 Bearer token
  }
  if (!userId) {
    return res.status(400).json({ error: "Missing userId" });
  }
  const userTable_laeq = `predicted_laeq_${userId}`;
  let q = `SELECT row_to_json(fc)
FROM (
    SELECT 'FeatureCollection' AS type,
           COALESCE(array_to_json(array_agg(f)), '[]'::json) AS features
    FROM (
        SELECT 'Feature' AS type,
               ST_AsGeoJSON(ST_Transform(lg.geom, 4326))::json AS geometry,
               row_to_json((SELECT l FROM (SELECT idreceive, timestep, laeq, bg_pk) AS l)) AS properties
        FROM ${userTable_laeq} AS lg
        WHERE timestep = ${time}
    ) AS f
) AS fc;`


  pool.query(q, (err, dbResponse) => {
    if (err) console.log(err);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(dbResponse.rows);
  }
  );
});

//获取完整receivers接口
router.get('/api/get_noice_receivers', (req, res) => {
  const query = `
    SELECT idreceive, ST_AsGeoJSON(geom) as geometry, laeq
    FROM filtered_receivers;
  `;

  pool.query(query, (err, dbResponse) => {
    if (err) {
      console.error("查询噪声接收器失败：", err);
      return res.status(500).json({ error: '查询失败' });
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(dbResponse.rows);
  });
});


router.get('/api/get_cars_time', (req, res) => {
  var time = req.query.time;
  const authHeader = req.headers.authorization;
  let userId = null;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    userId = authHeader.split(" ")[1]; // 提取 Bearer token
  }
  if (!userId) {
    return res.status(400).json({ error: "Missing userId" });
  }
  const userTable_vehicle = `vehicle_moving_data_${userId}`;
  let q = `SELECT row_to_json(fc) 
FROM (
    SELECT 'FeatureCollection' As type, 
           array_to_json(array_agg(f)) As features 
    FROM (
        SELECT 'Feature' As type, 
               ST_AsGeoJSON(lg.geom)::json As geometry, 
               row_to_json((SELECT l FROM (SELECT id,speed,type) As l)) As properties 
        FROM ${userTable_vehicle} As lg 
        WHERE timestep = ${time}
    ) As f
) As fc;
`
  //var q = "SELECT row_to_json (fc) FROM(SELECT 'FeatureCollection' As type , array_to_json ( array_agg (f))As features FROM(SELECT 'Feature' As type , ST_AsGeoJSON (lg.geom):: json As geometry, row_to_json ((SELECT l FROM ( Select uid,id,speed,acceleration, type ) As l)) As properties FROM  ag2417_22_g1.data As lg where time=" + time + ") As f) As fc;"
  pool.query(q, (err, dbResponse) => {
    if (err) console.log(err); //console.log(dbResponse.rows); // here dbResponse is available, your data processing logic goes here
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(dbResponse.rows);
  }
  );
});
//${time}
router.get('/api/get_noise_value', (req, res) => {
  const lng = req.query.longitude
  const lat = req.query.latitude
  //console.log(time, lng, lat)
  const authHeader = req.headers.authorization;
  let userId = null;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    userId = authHeader.split(" ")[1]; // 提取 Bearer token
  }
  if (!userId) {
    return res.status(400).json({ error: "Missing userId" });
  }
  const userTable_laeq = `predicted_laeq_${userId}`;
  const q = `
    WITH query_point AS (
      -- 创建给定坐标的点几何，确保设置为 EPSG:4326
      SELECT ST_SetSRID(ST_GeomFromText('POINT(${lng} ${lat})'), 4326) AS geom
    ),
    closest_point AS (
      -- 找出离给定坐标最近的点，确保使用 EPSG:4326 坐标系
      SELECT 
          m.idreceive
      FROM 
          ${userTable_laeq} m, 
          query_point qp
      -- 按地理距离排序，取出最近的点
      ORDER BY 
          ST_DistanceSphere(m.geom, qp.geom) -- 使用正确的坐标系进行距离计算
      LIMIT 1
    ),
    aggregated_data AS (
      -- 找出最近点的所有 timestep 数据，并合并 laeq
      SELECT 
          m.idreceive,
          array_agg(m.laeq ORDER BY m.timestep) AS laeq_list,
          ST_SetSRID(ST_Force2D(min(m.geom)), 4326) AS geom -- 这里去掉了额外的逗号
      FROM 
          ${userTable_laeq} m
      JOIN 
          closest_point cp ON m.idreceive = cp.idreceive
      GROUP BY 
          m.idreceive
    )
    -- 构建 GeoJSON 输出
    SELECT 
        json_build_object(
            'type', 'Feature',
            'geometry', ST_AsGeoJSON(geom)::json, -- 确保输出为标准经纬度坐标
            'properties', json_build_object(
                'idreceiver', idreceive,
                'laeq', laeq_list 
            )
        ) AS result
    FROM 
        aggregated_data;
  `
  pool.query(q, (err, results) => {
    if (err) {
      console.error('Database query error:', err); // 使用标准的错误输出
      res.status(500).json({ error: 'Internal Server Error' }); // 返回错误响应
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(results.rows);
  });
})


router.get('/api/get_building_id', (req, res) => {
  const polygon = req.query.polygon;

  if (!polygon) {
    return res.status(400).json({ error: "缺少 polygon 参数" });
  }

  let query = `SELECT id_0
  FROM buildings_soder
  WHERE ST_Intersects(
      geom,
      ST_Transform(
          ST_GeomFromText('POLYGON(${polygon})', 4326),  
      32633)  
  );`;

  pool.query(query, (err, dbResponse) => {
    if (err) {
      console.log(err);
      res.status(500).json({ error: "数据库查询失败" });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(dbResponse.rows);
  });
});

router.get('/api/get_receivers_to_building', (req, res) => {
  let query = `
    SELECT idreceive, bg_pk, pop 
    FROM filtered_receivers;
  `;

  pool.query(query, (err, dbResponse) => {
    if (err) {
      console.error("数据库查询失败:", err);
      return res.status(500).json({ error: "数据库查询失败" });
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(dbResponse.rows);
  });
});

router.get('/api/load_building', (req, res) => {
  let query = `
    SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', json_agg(
        json_build_object(
            'type', 'Feature',
            'id', id_0,
            'properties', json_build_object('color', '#7a7a7a'), -- 这里默认给个颜色
            'geometry', ST_AsGeoJSON(ST_Transform(geom, 4326))::json
        )
    )
) AS geojson
FROM buildings_soder;
  `;

  // console.log("使用的表名: buildings_soder");
  pool.query(query, (err, dbResponse) => {
    if (err) {
      console.error("数据库查询失败:", err);
      return res.status(500).json({ error: "数据库查询失败" });
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(dbResponse.rows);
  });
});

//获取路网的
// 路网接口
router.get('/api/load_road', (req, res) => {
  const query = `
    SELECT json_build_object(
      'type', 'FeatureCollection',
      'features', json_agg(
        json_build_object(
          'type', 'Feature',
          'id', id,
          'properties', json_build_object('color', '#ffcc00'),
          'geometry', ST_AsGeoJSON(ST_Transform(geom, 4326))::json
        )
      )
    ) AS geojson
    FROM road_network_1026;
  `;

  pool.query(query, (err, dbRes) => {
    if (err) {
      console.error("数据库查询失败:", err); // 打印详细错误
      return res.status(500).json({ error: err.message }); // 把错误信息返回前端
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(dbRes.rows);
  });
});






const { processEcarRatioAndPredict } = require('../composables/index')
router.get('/api/change_ecar_ratio', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    let userId = null;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      userId = authHeader.split(" ")[1]; // 提取 Bearer token
    }
    if (!userId) {
      return res.status(400).json({ error: "Missing userId" });
    }

    const ratio = parseFloat(req.query.ratio); // 获取 `ratio`，转换为浮点数

    if (isNaN(ratio) || ratio < 0 || ratio > 1) {
      return res.status(400).json({ error: "Invalid ecar_ratio, must be between 0 and 1" });
    }

    console.log(`Received ecar_ratio: ${ratio}`);

    console.log('userId:', userId)

    await processEcarRatioAndPredict(ratio, userId)

    console.log("所有时间步预测完成！");
    res.json({ success: true });

  } catch (error) {
    console.error("处理失败:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});


router.get('/api/get_receivers_to_building_time', (req, res) => {
  const time = req.query.time;
  const authHeader = req.headers.authorization;
  let userId = null;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    userId = authHeader.split(" ")[1]; // 提取 Bearer token
  }
  if (!userId) {
    return res.status(400).json({ error: "Missing userId" });
  }
  const userTable_laeq = `predicted_laeq_${userId}`;
  let q = `WITH receiver_over_noises AS (
    SELECT
        sr.bg_pk AS building_id,
        sr.pop AS population,
        sr.idreceive AS receiver_id,
        COUNT(CASE WHEN ldf.laeq > 65 THEN 1 END) AS over_noisecount
    FROM
        filtered_receivers sr
    LEFT JOIN
        ${userTable_laeq} ldf
    ON
        sr.idreceive = ldf.idreceive
    AND
        ldf.timestep <= ${time}  -- 在输入的 timestep 之前
    GROUP BY
        sr.bg_pk, sr.pop, sr.idreceive
)
SELECT
    ron.building_id,
    ron.population,
    ron.receiver_id,
    ron.over_noisecount,
    SUM(ron.over_noisecount) OVER (PARTITION BY ron.building_id) * ron.population AS building_sum
FROM
    receiver_over_noises ron
ORDER BY
    ron.building_id, ron.receiver_id;

`
  pool.query(q, (err, dbResponse) => {
    if (err) console.log(err); //console.log(dbResponse.rows); // here dbResponse is available, your data processing logic goes here
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(dbResponse.rows);
  }
  );
});

const format = require('pg-format');

router.get("/api/connect", async (req, res) => {
  const authHeader = req.headers.authorization;
  let userId = null;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    userId = authHeader.split(" ")[1];
  }

  if (!userId) {
    return res.status(400).json({ error: "Missing userId" });
  }

  console.log(`用户 ${userId} 连接，创建临时表`);

  const userTable_laeq = `predicted_laeq_${userId}`;
  const userTable_vehicle = `vehicle_moving_data_${userId}`;

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    // 1. 创建 laeq 表（结构）
    await client.query(format(`
      CREATE TABLE IF NOT EXISTS %I (
        timestep INT,
        idreceive INT,
        laeq FLOAT,
        geom GEOMETRY,
        bg_pk INT
      );
    `, userTable_laeq));

    // 2. 创建车辆临时表（结构+数据）
    await client.query(format(`
      CREATE TABLE IF NOT EXISTS %I AS TABLE vehicle_moving_data WITH NO DATA;
    `, userTable_vehicle));

    await client.query(format(`
      INSERT INTO %I SELECT * FROM vehicle_moving_data;
    `, userTable_vehicle));

    // 3. 创建索引
    await client.query(format(`
      CREATE INDEX IF NOT EXISTS idx_%I_timestep ON %I (timestep);
    `, userTable_laeq, userTable_laeq));

    await client.query(format(`
      CREATE INDEX IF NOT EXISTS idx_%I_timestep ON %I (timestep);
    `, userTable_vehicle, userTable_vehicle));

    await client.query('COMMIT');
    console.log(`✅ 临时表已创建`);
    res.json({ success: true, message: "临时表已创建" });

  } catch (error) {
    if (client) await client.query('ROLLBACK');
    console.error("❌ 创建临时表失败:", error);
    res.status(500).json({ error: "Internal Server Error" });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;

router.post("/api/logout", express.text(), async (req, res) => {
  try {
    /* const authHeader = req.headers.authorization;
    let userId = null;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      userId = authHeader.split(" ")[1]; // 提取 Bearer token
    } */

    const data = JSON.parse(req.body);
    const userId = data.userId;
    if (!userId) {
      return res.status(400).json({ error: "Missing userId" });
    }

    // **先终止用户的预测任务**
    processEcarRatioAndPredict.cancel(userId);

    console.log(`🔴 用户 ${userId} 退出，清理临时表`);

    const userTable_laeq = `predicted_laeq_${userId}`;
    const userTable_vehicle = `vehicle_moving_data_${userId}`;
    const dropTableQuery = `DROP TABLE IF EXISTS ${userTable_laeq};DROP TABLE IF EXISTS ${userTable_vehicle};`;

    const client = await pool.connect();
    await client.query(dropTableQuery);
    client.release();

    res.json({ success: true, message: "登出成功，临时表已删除" });

  } catch (error) {
    console.error("❌ 清理临时表失败:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// 生成路线的接口
router.get('/api/generateRoute', async (req, res) => {
  try {
    const { source, destination } = req.query;
    const sourcePoint = {
      lon: parseFloat(source[0]),
      lat: parseFloat(source[1])
    }

    const destinationPoint = {
      lon: parseFloat(destination[0]),
      lat: parseFloat(destination[1])
    }

    // console.log("后端解析后的坐标：", sourcePoint, destinationPoint);

    // 数据库部分
      // 1. 找最近的起点和终点节点
const { rows: startRows } = await pool.query(`
  SELECT id FROM road_network_noded_vertices_pgr
  ORDER BY the_geom <-> ST_SetSRID(ST_Point($1, $2), 4326)
  LIMIT 1;
`, [sourcePoint.lon, sourcePoint.lat]);

const { rows: endRows } = await pool.query(`
  SELECT id FROM road_network_noded_vertices_pgr
  ORDER BY the_geom <-> ST_SetSRID(ST_Point($1, $2), 4326)
  LIMIT 1;
`, [destinationPoint.lon, destinationPoint.lat]);

console.log('离起点最近的节点：', startRows[0]);
console.log('离终点最近的节点：', endRows[0]);

const startNodeId = parseInt(startRows[0].id, 10);  // 从对象提取id并转为整数
const endNodeId = parseInt(endRows[0].id, 10);

const sql = `
WITH route AS (
  SELECT * FROM pgr_dijkstra(
    'SELECT id, source, target, cost FROM road_network_noded',
    ARRAY[$1]::int[],
    ARRAY[$2]::int[],
    directed := false
  )
)
SELECT r.seq, r.node, r.edge, ST_AsGeoJSON(rn.geom) AS geom_geojson
FROM route r
LEFT JOIN road_network_noded rn ON r.edge = rn.id
ORDER BY r.seq;
`;


const { rows: routeRows } = await pool.query(sql, [startNodeId, endNodeId]);

// console.log('生成的路线数据：', routeRows);

if (!routeRows.length) {
  return res.status(404).json({ error: "No route found" });
}
console.log("生成路线成功，返回数据");
return res.json({ route: routeRows });


  } catch (error) {
    console.error("生成路线失败后端问题:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});





// ---------- 工具函数 ----------
const ANGLE_SIMILARITY_THRESHOLD = 0.7; // 相似度阈值 (0~1)
const adjustedPath = [];

function calculateBearing(from, to) {
  return turf.bearing(turf.point(from), turf.point(to));
}

function angleDeltaAbs(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function directionSimilarity(a, b) {
  if (a == null || b == null) return 0;
  const delta = angleDeltaAbs(a, b);
  return (1 + Math.cos(delta * Math.PI / 180)) / 2;
}

function isSameDirection(selfAngle, neighborAngle, similarityThreshold = ANGLE_SIMILARITY_THRESHOLD) {
  if (selfAngle == null || neighborAngle == null) return false;
  return directionSimilarity(selfAngle, neighborAngle) >= similarityThreshold;
}

// 判断邻居是否在前方
function isFront(myCoord, myBearingDeg, nbCoord) {
  const b = myBearingDeg * Math.PI / 180;
  const dir = [Math.cos(b), Math.sin(b)];
  const dx = nbCoord[0] - myCoord[0];
  const dy = nbCoord[1] - myCoord[1];
  const dot = dx * dir[0] + dy * dir[1];
  return dot > 0; // 点积 >0 => 在前方
}

function relativePositionByBearing(selfCoord, selfBearing, nbCoord, opts = {}) {
  const frontAngle = opts.frontAngle ?? 90;
  const maxLateral = opts.maxLateral ?? 4; 
  const nbBearing = calculateBearing(selfCoord, nbCoord);
  const delta = angleDeltaAbs(selfBearing, nbBearing);
  const distM = turf.distance(turf.point(selfCoord), turf.point(nbCoord), { units: 'kilometers' }) * 1000;
  const deltaRad = delta * Math.PI / 180;
  const along = distM * Math.cos(deltaRad);
  const lateral = Math.abs(distM * Math.sin(deltaRad));

  if (along > 0 && delta <= frontAngle && lateral <= maxLateral) {
    return { pos: 'front', along, lateral, deltaDeg: delta, distM, nbBearing };
  }
  if (along > 0 && delta <= frontAngle) {
    return { pos: 'front_but_lateral', along, lateral, deltaDeg: delta, distM, nbBearing };
  }
  return { pos: 'back', along, lateral, deltaDeg: delta, distM, nbBearing };
}

function weightedAvgSpeedFront(selfCoord, selfAngle, neighbors, opts = {}) {
  let total = 0, weightSum = 0;
  const rpOpts = {
    frontAngle: opts.frontAngle ?? 60,
    maxLateral: opts.maxLateral ?? 4
  };
  for (const nb of neighbors) {
    if (!nb || nb.speed == null || !isFinite(nb.speed)) continue;
    const rel = relativePositionByBearing(selfCoord, selfAngle, nb.coord, rpOpts);
    if (rel.pos !== 'front') continue;
    const sim = (nb.angle != null) ? directionSimilarity(selfAngle, nb.angle) : 0.5;
    const w = 0.5 + 0.5 * sim;
    total += nb.speed * w;
    weightSum += w;
  }
  return weightSum > 0 ? total / weightSum : null;
}

function dbSpeedToMs(raw) {
  if (raw == null || isNaN(raw)) return null;
  if (raw > 50) return raw * 1000 / 3600;
  return raw;
}

// ---------- 主逻辑 ----------
router.post('/api/generateCarRoute', async (req, res) => {
  try {
    const { carPath } = req.body;
    if (!carPath || carPath.length < 2) return res.status(400).json({ error: '无效 carPath 数据' });

    const IDEAL_SPEED_MS = 11 * 1000 / 3600;
    const STOP_SPEED_THRESHOLD_MS = 5 * 1000 / 3600;
    const MAX_ACCEL_MS2 = 2.5;
    const MAX_DECEL_MS2 = 4.5;
    const NEIGHBOR_DISTANCE_M = 60;
    const MAX_STEP_M = 200;
    const COLLISION_THRESHOLD = 3; // 碰撞容差 m
    const SAFE_DECEL = 5.0;

    let lastSpeed = 0;
    let traveled = 0;
    let lastCoord = [...carPath[0].coord];
   

    const line = turf.lineString(carPath.map(p => p.coord));
    const totalLength = turf.length(line, { units: 'kilometers' }) * 1000;

    adjustedPath.push({
      timestep: carPath[0].timestep,
      coord: lastCoord,
      speed: lastSpeed,
    });

    for (let i = 0; i < carPath.length - 1; i++) {
      const current = carPath[i];
      const next = carPath[i + 1];
      let timeDelta = next.timestep - current.timestep;
      if (timeDelta <= 0) timeDelta = 1;

      let selfAngle = calculateBearing(current.coord, next.coord);
      if (selfAngle < 0) selfAngle += 360;

      // ---------------- 数据库邻居 ----------------
      const result = await pool.query(`
        SELECT id, speed, angle,
               ST_X(geom) AS lon, ST_Y(geom) AS lat,
               ST_Distance(
                 geom::geography,
                 ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography
               ) AS dist_m
        FROM vehicle_moving_data
        WHERE timestep = $1 
          AND ST_DWithin(
                geom::geography,
                ST_SetSRID(ST_MakePoint($2,$3), 4326)::geography,
                $4
          )
        ORDER BY dist_m
        LIMIT 500
      `, [current.timestep, current.coord[0], current.coord[1], NEIGHBOR_DISTANCE_M]);

      const neighborsRaw = result.rows.map(r => {
        const lon = Number(r.lon);
        const lat = Number(r.lat);
        const speedMs = dbSpeedToMs(r.speed);
        const nbAngle = (r.angle == null) ? null : ((Number(r.angle) + 360) % 360);
        return { id: r.id, speed: speedMs, angle: nbAngle, coord: [lon, lat] };
      });

      // ---------------- 分类 ----------------
      const neighborsSameDir = neighborsRaw.filter(nb => nb.angle != null && isSameDirection(selfAngle, nb.angle));
      const neighborsFrontSameDir = neighborsSameDir.filter(nb => isFront(current.coord, selfAngle, nb.coord));

      // ---------------- 速度更新 ----------------
      const avgSpeedMs = weightedAvgSpeedFront(current.coord, selfAngle, neighborsFrontSameDir, { frontAngle: 60, maxLateral: 4 });

      const speedsMsFront = neighborsFrontSameDir.map(nb => nb.speed).filter(s => s != null && isFinite(s));
      const allNearlyZero = speedsMsFront.length > 0 && speedsMsFront.every(s => s <= STOP_SPEED_THRESHOLD_MS);

      if (allNearlyZero) lastSpeed = 0;
      else {
        const desiredMs = avgSpeedMs !== null ? avgSpeedMs : IDEAL_SPEED_MS;
        const delta = desiredMs - lastSpeed;
        lastSpeed += delta > 0
          ? Math.min(delta, MAX_ACCEL_MS2 * timeDelta)
          : Math.max(delta, -MAX_DECEL_MS2 * timeDelta);
        if (!isFinite(lastSpeed) || lastSpeed < 0) lastSpeed = 0;
      }

      // ---------------- 碰撞检测 ----------------
      const predictedDist = lastSpeed * timeDelta;
      const predictedTraveled = Math.min(traveled + predictedDist, totalLength);
      const predictedPt = turf.along(line, predictedTraveled / 1000, { units: 'kilometers' });
      const predictedCoord = predictedPt.geometry.coordinates;

      let willCollide = false;
      for (const nb of neighborsFrontSameDir) {
        const d = turf.distance(turf.point(predictedCoord), turf.point(nb.coord), { units: 'kilometers' }) * 1000;
        if (d < COLLISION_THRESHOLD) {
          willCollide = true;
          break;
        }
      }

      if (willCollide) {
        lastSpeed = Math.max(0, lastSpeed - SAFE_DECEL * timeDelta);
      }

      // ---------------- 更新位置 ----------------
      const stepDistance = Math.min(lastSpeed * timeDelta, MAX_STEP_M);
      traveled += stepDistance;
      if (traveled > totalLength) traveled = totalLength;

      const pt = turf.along(line, traveled / 1000, { units: 'kilometers' });
      lastCoord = pt.geometry.coordinates;

      adjustedPath.push({
        timestep: next.timestep,
        coord: lastCoord,
        speed: lastSpeed,
        selfAngle,
        neighborsForDisplay: neighborsRaw.map(nb => ({
          id: nb.id,
          coord: nb.coord,
          speed: nb.speed,
          angle: nb.angle
        })),
        neighborsFrontSameDir,
        neighborsSameDir,
      });
    }

    res.json({ message: '路线已重构完成', adjustedPath });

  } catch (err) {
    console.error('🚨 generateCarRoute 错误:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});



/// 存储路线接口
router.post('/api/saveCarRoute', async (req, res) => {
  try {
    const { userID, previewOnly } = req.body;  // 👈 前端可以传 previewOnly=true 来只看数据不插入
    const tableName = 'vehicle_moving_data_user_1750830642700_yo54lbcnv';

    console.log('🛻 收到前端数据 userID:', userID);

    if (!adjustedPath || !adjustedPath.length) {
      return res.status(400).json({ error: '❌ 没有可保存的路线，请先生成 adjustedPath' });
    }

    // 整理要插入的数据
    const dbRows = adjustedPath.map(row => ({
      id: `vehicle_${userID}`,
      x: row.coord[0],
      y: row.coord[1],
      angle: Math.round(row.selfAngle) || 0,
      speed: row.speed,
      timestep: row.timestep,
      type: 0
    }));

    console.log(`➡️ 将要处理 ${dbRows.length} 条数据`);

    // 如果是预览模式
    if (previewOnly) {
      return res.json({
        message: '📝 这是插入前的预览数据（前 5 条）',
        preview: dbRows.slice(0, 5),
        total: dbRows.length
      });
    }

    // 插入数据库
    const insertQuery = `
      INSERT INTO ${tableName}
        (id, x, y, angle, speed, timestep, geom, type)
      VALUES ($1, $2, $3, $4, $5, $6, ST_SetSRID(ST_MakePoint($2, $3), 4326), $7)
    `;

    for (const row of dbRows) {
      const values = [
        row.id,
        row.x,
        row.y,
        row.angle,
        row.speed,
        row.timestep,
        row.type
      ];
      await pool.query(insertQuery, values);
    }

    res.json({
      message: '✅ 路线已成功写入数据库',
      savedLength: dbRows.length
    });
  } catch (err) {
    console.error('🚨 saveCarRoute 错误:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});




module.exports = router;
