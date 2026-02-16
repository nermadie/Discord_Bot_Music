const { Client, GatewayIntentBits, Events } = require("discord.js");
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
} = require("@discordjs/voice");
const YouTube = require("youtube-sr").default; // Tìm kiếm YouTube
const play = require("play-dl"); // Xử lý Spotify
const { exec } = require("youtube-dl-exec"); // Phát nhạc
const fs = require("fs");
const path = require("path");
const ffmpegPath = require("ffmpeg-static");
require("dotenv").config();

// --- SETUP COOKIE ---
const COOKIE_FILE = path.join(__dirname, "cookies.txt");
if (process.env.YOUTUBE_COOKIE) {
  fs.writeFileSync(COOKIE_FILE, process.env.YOUTUBE_COOKIE);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

// Suppress ChildProcessError from manual skip (SIGTERM)
process.on("uncaughtException", (err) => {
  if (err.name === "ChildProcessError" && err.signalCode === "SIGTERM") {
    // Ignore - this is expected when skipping
    return;
  }
  // Re-throw other errors
  console.error("Uncaught Exception:", err);
});

const queue = new Map();

// Biến để theo dõi trạng thái Spotify
let spotifyEnabled = false;

client.once(Events.ClientReady, async () => {
  console.log(`Bot đã sẵn sàng! Đăng nhập với tên: ${client.user.tag}`);

  // Khởi tạo play-dl cho Spotify (bắt buộc để tránh lỗi)
  if (process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET) {
    try {
      await play.setToken({
        spotify: {
          client_id: process.env.SPOTIFY_CLIENT_ID,
          client_secret: process.env.SPOTIFY_CLIENT_SECRET,
          market: "VN",
        },
      });
      spotifyEnabled = true;
      console.log("✅ Spotify đã được kích hoạt!");
    } catch (err) {
      console.warn("⚠️ Không thể kích hoạt Spotify:", err.message);
      spotifyEnabled = false;
    }
  } else {
    console.warn(
      "⚠️ Thiếu SPOTIFY_CLIENT_ID và SPOTIFY_CLIENT_SECRET - Tính năng Spotify sẽ không hoạt động",
    );
    spotifyEnabled = false;
  }
});

client.on("messageCreate", async (message) => {
  if (message.author.bot || !message.content.startsWith("!")) return;

  const serverQueue = queue.get(message.guild.id);
  const args = message.content.slice(1).trim().split(/ +/);
  const command = args.shift().toLowerCase();

  try {
    if (command === "play" || command === "p")
      await execute(message, serverQueue, args.join(" "));
    else if (command === "skip" || command === "s") skip(message, serverQueue);
    else if (command === "stop") stop(message, serverQueue);
    else if (command === "queue" || command === "q")
      showQueue(message, serverQueue);
    else if (command === "np") nowPlaying(message, serverQueue);
    else if (command === "jump") jump(message, serverQueue, args);
    else if (command === "help") showHelp(message);
  } catch (error) {
    console.error(error);
    message.reply("Có lỗi xảy ra!");
  }
});

async function execute(message, serverQueue, query) {
  const voiceChannel = message.member.voice.channel;
  if (!voiceChannel) return message.reply("Bạn cần vào voice channel!");
  if (!query) return message.reply("Nhập tên bài hát hoặc link!");

  if (!serverQueue) {
    const queueContruct = {
      textChannel: message.channel,
      voiceChannel: voiceChannel,
      connection: null,
      player: null,
      songs: [],
      playing: true,
      isChangingSong: false, // Flag to prevent double shift
      currentSubprocess: null, // Track current yt-dlp subprocess
      manualSkip: false, // Flag for manual skip
    };
    queue.set(message.guild.id, queueContruct);
    serverQueue = queueContruct;
  }

  try {
    // --- XỬ LÝ ĐA NỀN TẢNG (SPOTIFY & YOUTUBE) ---

    // 1. Kiểm tra xem có phải Spotify không
    const spotifyType = play.sp_validate(query);

    if (spotifyType) {
      // Kiểm tra xem Spotify đã được kích hoạt chưa
      if (!spotifyEnabled) {
        return message.reply(
          "❌ Tính năng Spotify chưa được kích hoạt. Vui lòng thêm SPOTIFY_CLIENT_ID và SPOTIFY_CLIENT_SECRET vào file .env",
        );
      }

      // Xử lý link Spotify
      if (play.is_expired()) {
        try {
          await play.refreshToken();
        } catch (err) {
          console.error("Lỗi refresh token:", err);
          return message.reply(
            "❌ Không thể làm mới token Spotify. Vui lòng khởi động lại bot.",
          );
        }
      }

      let spotifyData;
      try {
        spotifyData = await play.spotify(query);
      } catch (err) {
        console.error("Lỗi Spotify:", err);
        return message.reply(
          "Lỗi Spotify: Có thể link sai hoặc bot chưa cấu hình Spotify API đúng cách.",
        );
      }

      if (spotifyType === "track") {
        // Bài hát lẻ
        const track = spotifyData;
        const song = {
          title: `${track.name} - ${track.artists[0].name}`, // Lưu Tên + Ca sĩ
          url: null, // Chưa có link YouTube, sẽ tìm khi phát (Lazy Load)
          duration: msToTime(track.durationInSec * 1000),
          isSpotify: true,
        };
        serverQueue.songs.push(song);
        message.reply(`🟢 Đã thêm từ Spotify: **${song.title}**`);
      } else if (spotifyType === "playlist" || spotifyType === "album") {
        // Playlist/Album
        const tracks = await spotifyData.all_tracks();
        message.reply(
          `⏳ Đang thêm ${tracks.length} bài từ Spotify ${spotifyType === "playlist" ? "Playlist" : "Album"}...`,
        );

        const songs = tracks.map((track) => ({
          title: `${track.name} - ${track.artists[0].name}`,
          url: null, // Lazy Load
          duration: msToTime(track.durationInSec * 1000),
          isSpotify: true,
        }));

        serverQueue.songs.push(...songs);
        message.reply(`✅ Đã thêm **${songs.length}** bài vào hàng chờ!`);
      }
    }

    // 2. Kiểm tra Playlist YouTube
    else if (YouTube.isPlaylist(query)) {
      message.reply("⏳ Đang tải YouTube Playlist...");
      const playlist = await YouTube.getPlaylist(query, {
        fetchAll: true,
        limit: 50,
      });
      if (!playlist || !playlist.videos.length)
        return message.reply("Playlist lỗi!");

      const songs = playlist.videos.map((video) => ({
        title: video.title,
        url: video.url,
        duration: video.durationFormatted,
      }));
      serverQueue.songs.push(...songs);
      message.reply(`✅ Đã thêm Playlist YouTube: **${playlist.title}**`);
    }

    // 3. Xử lý Link YouTube Video lẻ hoặc Search Từ khóa
    else {
      let song;
      if (YouTube.validate(query, "VIDEO")) {
        const video = await YouTube.getVideo(query);
        song = {
          title: video.title,
          url: video.url,
          duration: video.durationFormatted,
        };
      } else {
        const video = await YouTube.searchOne(query);
        if (!video) return message.reply("❌ Không tìm thấy!");
        song = {
          title: video.title,
          url: video.url,
          duration: video.durationFormatted,
        };
      }
      serverQueue.songs.push(song);
      message.reply(`🎵 Đã thêm **${song.title}**`);
    }

    // --- KẾT NỐI VÀ PHÁT ---
    if (!serverQueue.connection) {
      try {
        const connection = joinVoiceChannel({
          channelId: voiceChannel.id,
          guildId: message.guild.id,
          adapterCreator: message.guild.voiceAdapterCreator,
        });
        serverQueue.connection = connection;
        serverQueue.player = createAudioPlayer();
        connection.subscribe(serverQueue.player);

        serverQueue.player.on(AudioPlayerStatus.Idle, () => {
          const q = queue.get(message.guild.id);
          if (q && q.songs.length > 0 && !q.isChangingSong && !q.manualSkip) {
            q.isChangingSong = true;

            // Don't kill subprocess on normal end - it already finished naturally
            // Just clear the reference
            q.currentSubprocess = null;

            q.songs.shift();
            playSong(message.guild, q.songs[0]).finally(() => {
              if (q) q.isChangingSong = false;
            });
          }

          // Reset manual skip flag
          if (q) q.manualSkip = false;
        });

        serverQueue.player.on("error", (error) => {
          console.error("Player Error:", error);
          const q = queue.get(message.guild.id);
          if (q && q.songs.length > 0 && !q.isChangingSong) {
            q.isChangingSong = true;
            q.textChannel.send(`❌ Lỗi phát bài. Đang chuyển bài...`);

            // Kill subprocess on error to prevent broken pipe
            if (q.currentSubprocess) {
              try {
                q.currentSubprocess.kill("SIGKILL");
              } catch (err) {}
              q.currentSubprocess = null;
            }

            q.songs.shift();
            playSong(message.guild, q.songs[0]).finally(() => {
              if (q) q.isChangingSong = false;
            });
          }
        });

        playSong(message.guild, serverQueue.songs[0]);
      } catch (err) {
        console.log(err);
        queue.delete(message.guild.id);
        return message.reply("Lỗi kết nối voice!");
      }
    }
  } catch (error) {
    console.error("Execute Error:", error);
    if (serverQueue.songs.length === 0) queue.delete(message.guild.id);
    return message.reply("Lỗi khi xử lý yêu cầu!");
  }
}

async function playSong(guild, song) {
  const serverQueue = queue.get(guild.id);

  if (!song) {
    setTimeout(() => {
      if (queue.get(guild.id)?.songs.length === 0) {
        serverQueue.connection?.destroy();
        queue.delete(guild.id);
      }
    }, 60000);
    return;
  }

  // Kill previous subprocess if exists
  if (serverQueue.currentSubprocess) {
    try {
      serverQueue.currentSubprocess.kill("SIGKILL");
    } catch (err) {
      console.error("Error killing previous subprocess:", err);
    }
    serverQueue.currentSubprocess = null;
  }

  try {
    console.log(`[STREAM] Đang chuẩn bị: ${song.title}`);

    // --- LAZY LOADING: TÌM LINK YOUTUBE NẾU CHƯA CÓ ---
    if (!song.url) {
      serverQueue.textChannel.send(
        `🔎 Đang tìm audio cho: **${song.title}**...`,
      );
      try {
        const searchResult = await YouTube.searchOne(song.title);
        if (searchResult) {
          song.url = searchResult.url; // Cập nhật URL thật
        } else {
          throw new Error("Không tìm thấy bài hát trên YouTube");
        }
      } catch (err) {
        serverQueue.textChannel.send(
          `❌ Không tìm thấy bản nhạc cho: ${song.title}, đang bỏ qua.`,
        );
        // Let the Idle event handler take care of shifting
        serverQueue.player.stop();
        return;
      }
    }

    // --- PHÁT NHẠC BẰNG YT-DLP ---
    const flags = {
      output: "-",
      quiet: true,
      format: "bestaudio",
      limitRate: "100K",
      ffmpegLocation: require("ffmpeg-static"),
      noPlaylist: true,
    };

    if (fs.existsSync(COOKIE_FILE)) {
      const cookieContent = fs.readFileSync(COOKIE_FILE, "utf-8");
      if (cookieContent.includes(".youtube.com")) flags.cookies = COOKIE_FILE;
    }

    const subprocess = exec(song.url, flags, {
      stdio: ["ignore", "pipe", "pipe"],
    });

    // Store subprocess reference for cleanup
    serverQueue.currentSubprocess = subprocess;

    if (!subprocess.stdout) throw new Error("Không có luồng output từ yt-dlp");

    // Kill subprocess when it exits to clean up
    subprocess.on("exit", (code, signal) => {
      if (serverQueue.currentSubprocess === subprocess) {
        serverQueue.currentSubprocess = null;
      }
      // Don't log error if killed by SIGTERM (manual skip)
      if (code !== 0 && code !== null && signal !== "SIGTERM") {
        console.log(`yt-dlp exited with code ${code} for: ${song.title}`);
      }
    });

    subprocess.on("error", (err) => {
      // Ignore error if process was killed (this is expected during skip)
      if (err.killed || err.signal === "SIGTERM") {
        return;
      }
      console.error("Subprocess error:", err);
      if (serverQueue.currentSubprocess === subprocess) {
        serverQueue.currentSubprocess = null;
      }
    });

    const resource = createAudioResource(subprocess.stdout, {
      inputType: "arbitrary",
    });

    serverQueue.player.play(resource);
    serverQueue.textChannel.send(
      `🎶 Đang phát: **${song.title}** [${song.duration}]`,
    );
  } catch (error) {
    console.error("Play Error:", error);
    serverQueue.textChannel.send(
      `❌ Không thể phát **${song.title}**. Đang bỏ qua...`,
    );

    // Trigger player.stop() to let the Idle event handle the shift
    if (serverQueue.player) {
      serverQueue.player.stop();
    }
  }
}

// Hàm chuyển đổi giây sang phút:giây
function msToTime(duration) {
  var seconds = Math.floor((duration / 1000) % 60),
    minutes = Math.floor((duration / (1000 * 60)) % 60),
    hours = Math.floor((duration / (1000 * 60 * 60)) % 24);
  hours = hours < 10 ? "0" + hours : hours;
  minutes = minutes < 10 ? "0" + minutes : minutes;
  seconds = seconds < 10 ? "0" + seconds : seconds;
  if (hours === "00") return minutes + ":" + seconds;
  return hours + ":" + minutes + ":" + seconds;
}

function showQueue(message, serverQueue) {
  if (!serverQueue || serverQueue.songs.length === 0)
    return message.reply("Queue trống!");
  const current = serverQueue.songs[0];
  const list = serverQueue.songs
    .slice(1, 11)
    .map((s, i) => `**${i + 1}.** ${s.title} [${s.duration}]`)
    .join("\n");
  let content = `**▶️ Đang phát:** ${current.title} [${current.duration}]\n\n**Danh sách chờ:**\n${list}`;
  if (serverQueue.songs.length > 11)
    content += `\n\n*...và còn ${serverQueue.songs.length - 11} bài nữa.*`;
  message.reply(content);
}

function jump(message, serverQueue, args) {
  if (!serverQueue || serverQueue.songs.length <= 1)
    return message.reply("Không có đủ bài hát!");
  const index = parseInt(args[0]);
  if (isNaN(index) || index < 1 || index >= serverQueue.songs.length)
    return message.reply(`Nhập số từ 1 đến ${serverQueue.songs.length - 1}!`);
  const songToMove = serverQueue.songs.splice(index, 1)[0];
  serverQueue.songs.splice(1, 0, songToMove);
  message.reply(`⬆️ Đã ưu tiên bài **${songToMove.title}**!`);
}

function skip(message, serverQueue) {
  if (!serverQueue) return message.reply("Không có bài nào!");
  if (serverQueue.songs.length === 0) return message.reply("Không có bài nào!");
  if (serverQueue.isChangingSong)
    return message.reply("Đang xử lý, vui lòng đợi...");

  serverQueue.isChangingSong = true;
  serverQueue.manualSkip = true;

  // QUAN TRỌNG: Kill subprocess TRƯỚC để ngăn broken pipe
  if (serverQueue.currentSubprocess) {
    try {
      // Kill ngay lập tức
      serverQueue.currentSubprocess.kill("SIGTERM");
      serverQueue.currentSubprocess = null;
    } catch (err) {
      console.error("Error killing subprocess:", err);
    }
  }

  // SAU ĐÓ mới stop player
  serverQueue.player.stop();

  // Chờ cleanup rồi phát bài mới
  setTimeout(() => {
    if (!serverQueue) return;

    serverQueue.songs.shift();

    if (serverQueue.songs.length > 0) {
      playSong(message.guild, serverQueue.songs[0]).finally(() => {
        if (serverQueue) serverQueue.isChangingSong = false;
      });
      message.reply("⏭️ Skipped!");
    } else {
      serverQueue.isChangingSong = false;
      message.reply("⏭️ Skipped! (Hết bài hát)");
    }
  }, 100);
}

function stop(message, serverQueue) {
  if (!serverQueue) return message.reply("Không có nhạc!");
  serverQueue.songs = [];
  serverQueue.player.stop();
  message.reply("⏹️ Stopped!");
}

function nowPlaying(message, serverQueue) {
  if (!serverQueue?.songs[0]) return message.reply("Không phát gì cả!");
  message.reply(`🎵 **${serverQueue.songs[0].title}**`);
}

function showHelp(message) {
  message.reply(
    `**Bot Music Đa Năng:**\n\`!play <Spotify/YouTube>\`, \`!queue\`, \`!jump\`, \`!skip\`, \`!stop\`, \`!np\``,
  );
}

client.login(process.env.DISCORD_TOKEN);
