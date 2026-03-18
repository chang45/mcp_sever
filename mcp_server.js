#!/usr/bin/env node
/**
 * MCP Server 示例：天气查询 + 位置获取（Node.js 版）
 * 
 * 安装依赖：npm install @modelcontextprotocol/sdk node-fetch
 * 运行方式：node mcp_server.js
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import fetch from "node-fetch";

// ──────────────────────────────────────────────
// 初始化 MCP Server
// ──────────────────────────────────────────────
const server = new Server(
  { name: "weather-location-server", version: "1.0.0" },
  { capabilities: { tools: {} } }
);


// ──────────────────────────────────────────────
// 注册工具列表
// ──────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "get_weather",
        description: "获取指定城市的实时天气信息（温度、湿度、天气状况）",
        inputSchema: {
          type: "object",
          properties: {
            city: {
              type: "string",
              description: "城市名称，支持中文或英文，例如：北京 / Beijing",
            },
          },
          required: ["city"],
        },
      },
      {
        name: "get_location",
        description: "根据 IP 地址获取地理位置（国家、城市、经纬度）",
        inputSchema: {
          type: "object",
          properties: {
            ip: {
              type: "string",
              description: "要查询的 IP 地址，留空则自动查询当前公网 IP 的位置",
            },
          },
          required: [],
        },
      },
    ],
  };
});


// ──────────────────────────────────────────────
// 工具实现：天气查询
// 使用 Open-Meteo（免费，无需 API Key）
// ──────────────────────────────────────────────
async function fetchWeather(city) {
  // 第一步：城市名 → 经纬度
  const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
  geoUrl.searchParams.set("name", city);
  geoUrl.searchParams.set("count", "1");
  geoUrl.searchParams.set("language", "zh");
  geoUrl.searchParams.set("format", "json");

  const geoRes = await fetch(geoUrl.toString());
  const geoData = await geoRes.json();

  if (!geoData.results || geoData.results.length === 0) {
    return `❌ 找不到城市：${city}，请检查城市名是否正确`;
  }

  const { latitude: lat, longitude: lon, name: cityName, country } = geoData.results[0];

  // 第二步：经纬度 → 天气
  const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
  weatherUrl.searchParams.set("latitude", lat);
  weatherUrl.searchParams.set("longitude", lon);
  weatherUrl.searchParams.set("current", [
    "temperature_2m",
    "relative_humidity_2m",
    "apparent_temperature",
    "weather_code",
    "wind_speed_10m",
  ].join(","));
  weatherUrl.searchParams.set("timezone", "auto");

  const weatherRes = await fetch(weatherUrl.toString());
  const weatherData = await weatherRes.json();
  const current = weatherData.current;

  // WMO 天气代码 → 中文描述
  const wmoDesc = {
    0: "☀️ 晴天", 1: "🌤 大部晴朗", 2: "⛅ 局部多云", 3: "☁️ 阴天",
    45: "🌫 雾", 48: "🌫 冻雾",
    51: "🌦 小毛毛雨", 53: "🌦 中毛毛雨", 55: "🌧 大毛毛雨",
    61: "🌧 小雨", 63: "🌧 中雨", 65: "🌧 大雨",
    71: "🌨 小雪", 73: "🌨 中雪", 75: "❄️ 大雪",
    80: "🌦 小阵雨", 81: "🌧 中阵雨", 82: "⛈ 大阵雨",
    95: "⛈ 雷暴", 96: "⛈ 雷暴伴小冰雹", 99: "⛈ 雷暴伴大冰雹",
  };
  const desc = wmoDesc[current.weather_code] ?? `天气代码 ${current.weather_code}`;

  return [
    `📍 ${cityName}，${country}`,
    `🌡 气温：${current.temperature_2m}°C（体感 ${current.apparent_temperature}°C）`,
    `💧 湿度：${current.relative_humidity_2m}%`,
    `💨 风速：${current.wind_speed_10m} km/h`,
    `🌤 天气：${desc}`,
  ].join("\n");
}


// ──────────────────────────────────────────────
// 工具实现：IP 位置查询
// 使用 ip-api.com（免费，45次/分钟）
// ──────────────────────────────────────────────
async function fetchLocation(ip = "") {
  const target = ip ? ip : "";
  const url = `http://ip-api.com/json/${target}?lang=zh-CN&fields=status,message,country,regionName,city,lat,lon,isp,query`;

  const res = await fetch(url);
  const data = await res.json();

  if (data.status !== "success") {
    return `❌ 位置查询失败：${data.message ?? "未知错误"}`;
  }

  return [
    `🌐 IP 地址：${data.query}`,
    `📍 位置：${data.country} / ${data.regionName} / ${data.city}`,
    `🗺 经纬度：${data.lat}, ${data.lon}`,
    `📡 运营商：${data.isp}`,
  ].join("\n");
}


// ──────────────────────────────────────────────
// 工具调用分发
// ──────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let text;

    if (name === "get_weather") {
      const city = (args?.city ?? "").trim();
      if (!city) {
        text = "❌ 请提供城市名称";
      } else {
        text = await fetchWeather(city);
      }
    } else if (name === "get_location") {
      const ip = (args?.ip ?? "").trim();
      text = await fetchLocation(ip);
    } else {
      text = `❌ 未知工具：${name}`;
    }

    return {
      content: [{ type: "text", text }],
    };
  } catch (err) {
    const msg = err.code === "FETCH_ERROR" || err.name === "FetchError"
      ? "❌ 请求超时，请检查网络连接"
      : `❌ 工具执行出错：${err.message}`;

    return {
      content: [{ type: "text", text: msg }],
      isError: true,
    };
  }
});


// ──────────────────────────────────────────────
// 启动 Server（stdio 模式，供 Claude 调用）
// ──────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("✅ MCP Server 已启动，等待 Claude 连接...");
}

main().catch((err) => {
  console.error("启动失败：", err);
  process.exit(1);
});
