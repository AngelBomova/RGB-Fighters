import { selectionColors, fighterUnlocked, hardClearCount, forcedColor as getLockedSecretColor } from '../server/combat/access.js';
import { useArena } from './useArena';
import { createMatch } from '../server/combat/match.js';
import { drawChampion } from './render';
import Customize from './Customize';
import MoveList from './MoveList';
import { DEFAULT_P1, DEFAULT_P2, DEFAULT_P1_CONTROLLER, ACTION_LABELS, commandText, localSlot, visiblePins, migrate, upgradeController } from './bindings';
import homepageUrl from "./assets/homepage.png";
import rgbLogoUrl from "./assets/RGBlogo.png";
import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "./api";
import Login from "./online/Login";
import Leaderboard from "./online/Leaderboard";
import { createSocket } from "./socket";

const rgbSoundModules = import.meta.glob("./assets/RGBsounds/*", { eager: true, import: "default" });
const RGB_SOUND_URLS = Object.fromEntries(
  Object.entries(rgbSoundModules).map(([path, url]) => {
    const fileName = path.split("/").pop() || "";
    const soundName = fileName.replace(/\.[^.]+$/, "");
    return [soundName, url];
  })
);

const ONLINE_STAGE_CHOICES = [
  { key: "default", name: "Classic" },
  { key: "recursion", name: "Recursion" },
  { key: "sky", name: "Sky" },
  { key: "hourglass", name: "Hourglass" },
  { key: "bottom", name: "Bottom" },
];

function LadderChampion({color,outfit}) {
  const canvas=useRef(null);
  useEffect(()=>{
    const [winner]=createMatch({humans:[{slot:"p1",team:1,color,outfit}],ai:[]}).fighters;
    let frame;
    const animate=now=>{
      drawChampion(canvas.current,winner,now*.06);
      frame=requestAnimationFrame(animate);
    };
    frame=requestAnimationFrame(animate);
    return ()=>cancelAnimationFrame(frame);
  },[color,outfit]);
  return <canvas ref={canvas} aria-label={color+" victory dance"} width="512" height="480"
    className="mx-auto" style={{width:"min(260px, 34vh)",height:"auto"}} />;
}

function FighterGame() {
  const [tailwindLoaded, setTailwindLoaded] = useState(false);

  const [mode, setMode] = useState("home");

  const [menuStep, setMenuStep] = useState("idle");
  const menuStepRef = useRef(menuStep);

  const [user, setUser] = useState(null);
  const [wardrobe,setWardrobe] = useState({});

  const [achievements, setAchievements] = useState([]);
  const [userRank, setUserRank] = useState(null);
  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem('rgb_token');
    } catch {
      return null;
    }
  });
  const outfits=token && wardrobe.token===token ? wardrobe.outfits : {};
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  const [friendsData, setFriendsData] = useState({
    incoming: [],
    outgoing: [],
    friends: [],
    private1v1Requests: [],
    private2v2Requests: [],
    online2v2Requests: [],
    acceptedInvites: [],
  });
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendsMessage, setFriendsMessage] = useState("");

  useEffect(() => {
    if (!token) return;
    let mounted = true;
    api.me(token).then((u) => {
      if (!mounted) return;
      setUser(u);
    }).catch(() => {
      localStorage.removeItem('rgb_token');
      setToken(null);
      setUser(null);
    });
    return () => (mounted = false);
  }, [token]);

  useEffect(() => {
    if (!token) {
      setAchievements([]);
      return;
    }
    let mounted = true;
    api.getAchievements(token).then((data) => {
      if (!mounted) return;
      setWardrobe({token,outfits:data.outfits || {}});
      setAchievements(Array.isArray(data?.achievements) ? data.achievements : []);
    }).catch(() => {
      if (mounted) setAchievements([]);
    });
    return () => (mounted = false);
  }, [token]);

  const refreshAchievements = () => {
    const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("rgb_token") : null);
    if (!authToken) return;
    api.getAchievements(authToken).then((data) => {
      setWardrobe({token:authToken,outfits:data.outfits || {}});
      setAchievements(Array.isArray(data?.achievements) ? data.achievements : []);
    }).catch(() => {});
  };

  const refreshOnlineUser = () => {
    const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("rgb_token") : null);
    if (!authToken) return;
    api.me(authToken).then((updatedUser) => {
      setUser(updatedUser);
    }).catch(() => {});
  };

  useEffect(() => {
    if (!user?.username) {
      setUserRank(null);
      return;
    }
    let mounted = true;
    api.getRank(user.username).then((rank) => {
      if (mounted) setUserRank(rank);
    }).catch(() => {
      if (mounted) setUserRank(null);
    });
    return () => (mounted = false);
  }, [user?.username, user?.wins, user?.losses]);

  const socketRef = useRef(null);
  const [opponentDisconnected, setOpponentDisconnected] = useState(false);
  const [forfeitRemaining, setForfeitRemaining] = useState(0);
  const forfeitIntervalRef = useRef(null);
  const [queueing, setQueueing] = useState(false);
  const [matched, setMatched] = useState(null); // { matchId, opponent, side }
  const [charSelect, setCharSelect] = useState(null); // { timeLeft, matchId }
  const [onlineError, setOnlineError] = useState("");
  const [onlinePlayerNames, setOnlinePlayerNames] = useState({ p1: "", p2: "" });
  const onlineMatchRef = useRef(null); // { matchId, side }
  const remoteRef = useRef(null);
  const inputRef = useRef(null);
  const deviceRef = useRef("keyboard");
  const trainingRef = useRef({guard:"off", boxes:false, frames:false});
  const [training, setTraining] = useState(trainingRef.current);
  const [moveSlot,setMoveSlot] = useState("p1");
  const [pins,setPins] = useState([]);
  const [pinDevice,setPinDevice] = useState("keyboard");
  const [restart, setRestart] = useState(0);
  const pendingPrivateInviteRef = useRef(null);
  const pendingTeamInviteRef = useRef(null);

  const sendOnlineMapVote = (stageKey, { playSound = true } = {}) => {
    const matchId = charSelect?.matchId || (matched && matched.matchId) || (onlineMatchRef.current && onlineMatchRef.current.matchId);
    if (!socketRef.current || !matchId || !ONLINE_STAGE_CHOICES.some((stageChoice) => stageChoice.key === stageKey)) return;
    if (playSound) playSfx("menu_select");
    setCharSelect((prev) => prev ? { ...prev, map: stageKey } : prev);
    socketRef.current.emit('map:selected', { matchId, stage: stageKey });
  };

  useEffect(() => {
    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      if (forfeitIntervalRef.current) {
        clearInterval(forfeitIntervalRef.current);
        forfeitIntervalRef.current = null;
      }
      setOpponentDisconnected(false);
    };
  }, []);

  useEffect(() => {
    if (!charSelect) return;
    let remaining = charSelect.timeLeft || 20000;
    const iv = setInterval(() => {
      remaining -= 250;
      setCharSelect((s) => (s ? { ...s, timeLeft: Math.max(0, remaining) } : null));
      if (remaining <= 0) clearInterval(iv);
    }, 250);
    return () => clearInterval(iv);
  }, [charSelect]);

  useEffect(() => {
    if (!charSelect || charSelect.timeLeft > 0) return;
    if (!charSelect.me) {
      clearOnlineSession({ disconnectSocket: false, keepLobby: false });
      setMode("home");
      setMenuStep("idle");
      return;
    }
    if (!charSelect.map) {
      const randomStage = ONLINE_STAGE_CHOICES[Math.floor(Math.random() * ONLINE_STAGE_CHOICES.length)].key;
      sendOnlineMapVote(randomStage, { playSound: false });
    }
  }, [charSelect?.timeLeft]);

  const [p1Color, setP1Color] = useState(null);
  const [p2Color, setP2Color] = useState(null);
  const [opp1Color, setOpp1Color] = useState(null);
  const [opp2Color, setOpp2Color] = useState(null);
  const [difficulty, setDifficulty] = useState(null);
  const [stage, setStage] = useState(null);

  const [ladderIndex, setLadderIndex] = useState(0);
  const [, setLadderLoss] = useState(false);
  const [ladderWin, setLadderWin] = useState(false);
  const [ladderOppOrder, setLadderOppOrder] = useState([]);
  const ladderAchievementSentRef = useRef("");
  const [ladderExitConfirmOpen, setLadderExitConfirmOpen] = useState(false);

  const canvasRef = useRef(null);

  const [isFullscreen, setIsFullscreen] = useState(false);

const toggleFullscreen = async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen();
      setIsFullscreen(false);
    }
  } catch (err) {
    console.error("Fullscreen failed:", err);
  }
};


  const keysPressed = useRef({});
  const fightersRef = useRef([]);
  const onlineReturnScheduledRef = useRef(false);
  const pausedRef = useRef(false);

  const practiceRefreshRef = useRef(null);
  const musicAudioRef = useRef({});
  const sfxAudioPoolRef = useRef({});
  const sfxAudioIndexRef = useRef({});
  const currentMusicRef = useRef("");
  const audioUnlockedRef = useRef(false);
  const [musicReady, setMusicReady] = useState(false);
  const defaultApiBaseUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost:3001";
  const apiBaseUrl = String(import.meta.env.VITE_API_URL || import.meta.env.VITE_SOCKET_URL || import.meta.env.VITE_API_BASE || defaultApiBaseUrl).replace(/\/api\/?$/, "").replace(/\/$/, "");
  const [musicVolume, setMusicVolume] = useState(() => {
    try {
      const raw = localStorage.getItem("rgb_fighters_music_volume_v1") ?? localStorage.getItem("rgb_fighters_master_volume_v1");
      const parsed = raw == null ? 50 : Number(raw);
      return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : 50;
    } catch {
      return 50;
    }
  });
  const [sfxVolume, setSfxVolume] = useState(() => {
    try {
      const raw = localStorage.getItem("rgb_fighters_sfx_volume_v1") ?? localStorage.getItem("rgb_fighters_master_volume_v1");
      const parsed = raw == null ? 50 : Number(raw);
      return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : 50;
    } catch {
      return 50;
    }
  });
  const musicVolumeRef = useRef(musicVolume);
  const sfxVolumeRef = useRef(sfxVolume);

  const timeoutsRef = useRef([]);
  const setManagedTimeout = (fn, ms) => {
    const id = window.setTimeout(fn, ms);
    timeoutsRef.current.push(id);
    return id;
  };
  const clearAllTimeouts = () => {
    for (const id of timeoutsRef.current) window.clearTimeout(id);
    timeoutsRef.current = [];
  };

  useEffect(() => clearAllTimeouts, []);

  const [fatalScene, setFatalScene] = useState(false);
  const [inDrill, setInDrill] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [roundWinnerText, setRoundWinnerText] = useState(null);
  const [matchWinnerText, setMatchWinnerText] = useState(null);
  const loadBinds = (key, fallback) => {
    try {
      return migrate(JSON.parse(localStorage.getItem(key)), fallback);
    } catch {
      return fallback;
    }
  };


  const [p1Binds, setP1Binds] = useState(() => loadBinds("rgb_fighters_keybinds_p1_v4", DEFAULT_P1));
  const [p2Binds, setP2Binds] = useState(() => {
    const binds = loadBinds("rgb_fighters_keybinds_p2_v4", DEFAULT_P2);
    return Object.fromEntries(Object.entries(binds).map(([k,v]) => [k,Object.values(p1Binds).includes(v) ? "" : v]));
  });
  const [p1ControllerBinds, setP1ControllerBinds] = useState(() => {
    try {
      const saved=localStorage.getItem("rgb_fighters_controller_binds_p1_v3");
      if (saved) return migrate(JSON.parse(saved), DEFAULT_P1_CONTROLLER);
      return upgradeController(JSON.parse(localStorage.getItem("rgb_fighters_controller_binds_p1_v2")));
    } catch { return DEFAULT_P1_CONTROLLER; }
  });
  const p1BindsRef = useRef(p1Binds);
  const p2BindsRef = useRef(p2Binds);
  const p1ControllerBindsRef = useRef(p1ControllerBinds);
  const previousGamepadPressedRef = useRef({});

  useEffect(() => {
    p1BindsRef.current = p1Binds;
    try {
      localStorage.setItem("rgb_fighters_keybinds_p1_v4", JSON.stringify(p1Binds));
    } catch { /* Continue if browser storage or media is unavailable. */ }
  }, [p1Binds]);

  useEffect(() => {
    p1ControllerBindsRef.current = p1ControllerBinds;
    try {
      localStorage.setItem("rgb_fighters_controller_binds_p1_v3", JSON.stringify(p1ControllerBinds));
    } catch { /* Continue if browser storage or media is unavailable. */ }
  }, [p1ControllerBinds]);

  useEffect(() => {
  const onFullscreenChange = () => {
    setIsFullscreen(!!document.fullscreenElement);
  };

  document.addEventListener("fullscreenchange", onFullscreenChange);

  return () => {
    document.removeEventListener("fullscreenchange", onFullscreenChange);
  };
}, []);

  useEffect(() => {
    p2BindsRef.current = p2Binds;
    try {
      localStorage.setItem("rgb_fighters_keybinds_p2_v4", JSON.stringify(p2Binds));
    } catch { /* Continue if browser storage or media is unavailable. */ }
  }, [p2Binds]);

  useEffect(() => {
    musicVolumeRef.current = musicVolume;
    try {
      localStorage.setItem("rgb_fighters_music_volume_v1", String(musicVolume));
    } catch { /* Continue if browser storage or media is unavailable. */ }

    for (const audio of Object.values(musicAudioRef.current)) {
      audio.volume = 0.35 * (musicVolume / 100);
    }

    const activeName = currentMusicRef.current;
    if (activeName && musicAudioRef.current[activeName]) {
      musicAudioRef.current[activeName].volume = 0.35 * (musicVolume / 100);
    }
  }, [musicVolume]);

  useEffect(() => {
    sfxVolumeRef.current = sfxVolume;
    try {
      localStorage.setItem("rgb_fighters_sfx_volume_v1", String(sfxVolume));
    } catch { /* Continue if browser storage or media is unavailable. */ }
    for (const audio of Object.values(sfxAudioPoolRef.current).flat()) {
      audio.volume = 0.65 * (sfxVolume / 100);
    }
  }, [sfxVolume]);

  useEffect(() => {
    if (Object.keys(musicAudioRef.current).length) return;

    const musicNames = {
      menu: "menu_theme",
      default: "stage_default",
      recursion: "stage_recursion",
      sky: "stage_sky",
      hourglass: "stage_hourglass",
      bottom: "stage_bottom",
    };

    const tracks = {};

    for (const [key, soundName] of Object.entries(musicNames)) {
      const url = RGB_SOUND_URLS[soundName];
      if (!url) continue;
      const audio = new Audio(url);
      audio.loop = true;
      audio.volume = 0.35 * (musicVolumeRef.current / 100);
      audio.preload = "auto";
      tracks[key] = audio;
    }

    musicAudioRef.current = tracks;

    const musicSoundNames = new Set(Object.values(musicNames));
    const sfxPools = {};
    for (const [name, url] of Object.entries(RGB_SOUND_URLS)) {
      if (musicSoundNames.has(name)) continue;
      sfxPools[name] = Array.from({ length: 6 }, () => {
        const audio = new Audio(url);
        audio.preload = "auto";
        audio.volume = 0.65 * (sfxVolumeRef.current / 100);
        return audio;
      });
      sfxAudioIndexRef.current[name] = 0;
    }
    sfxAudioPoolRef.current = sfxPools;

    setMusicReady(true);

    return () => {
      Object.values(tracks).forEach((audio) => audio.pause());
      Object.values(sfxPools).flat().forEach((audio) => {
        audio.pause();
        audio.src = "";
      });
      musicAudioRef.current = {};
      sfxAudioPoolRef.current = {};
      sfxAudioIndexRef.current = {};
      currentMusicRef.current = "";
    };
  }, []);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("keyboard");
  const [listeningFor, setListeningFor] = useState(null);
  const listeningForRef = useRef(null);

  const toggleMatchSettings = () => {
    if (!pausedRef.current) setSettingsTab("moves");
    setSettingsOpen(open => !open);
  };

  useEffect(() => {
    listeningForRef.current = listeningFor;
  }, [listeningFor]);

  useEffect(() => {
    pausedRef.current = settingsOpen;
    keysPressed.current = {};
    inputRef.current?.();
    if (menuStep !== "playing" && settingsTab === "moves") setSettingsTab("keyboard");

    if (!settingsOpen) {
      listeningForRef.current = null;
      setListeningFor(null);
    }
  }, [settingsOpen, mode, menuStep, settingsTab]);

  useEffect(() => {
    const handleBlur = () => {
      keysPressed.current = {};
      inputRef.current?.();
    };

    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleBlur);

    return () => {
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleBlur);
    };
  }, [mode]);

  const stopMusic = () => {
    const currentName = currentMusicRef.current;
    if (!currentName) return;

    const audio = musicAudioRef.current[currentName];
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }

    currentMusicRef.current = "";
  };

  const playMusic = (name) => {
    if (!name) return;

    const audio = musicAudioRef.current[name];
    if (!audio) return;

    if (currentMusicRef.current === name && !audio.paused) return;

    if (currentMusicRef.current !== name) {
      stopMusic();
      currentMusicRef.current = name;
    }

    audio.volume = 0.35 * (musicVolumeRef.current / 100);
    audio.loop = true;
    if (audio.paused) audio.currentTime = 0;
    audio.play().catch(() => {});
  };

  const playSfx = (name) => {
    const url = RGB_SOUND_URLS[name];
    if (!url) return;

    try {
      const pool = sfxAudioPoolRef.current[name];
      let audio = null;
      if (pool?.length) {
        const startIndex = sfxAudioIndexRef.current[name] || 0;
        audio = pool.find((item) => item.paused || item.ended);
        if (!audio && pool.length < 12) {
          audio = new Audio(url);
          audio.preload = "auto";
          pool.push(audio);
        }
        if (!audio) audio = pool[startIndex % pool.length];
        sfxAudioIndexRef.current[name] = (startIndex + 1) % pool.length;
      } else {
        audio = new Audio(url);
      }
      audio.pause();
      audio.currentTime = 0;
      audio.volume = 0.65 * (sfxVolumeRef.current / 100);
      audio.play().catch(() => {});
    } catch { /* Continue if browser storage or media is unavailable. */ }
  };

  const getAuthToken = () => token || (typeof localStorage !== "undefined" ? localStorage.getItem("rgb_token") : null);

  const refreshFriends = () => {
    const authToken = getAuthToken();
    if (!authToken) return;
    setFriendsLoading(true);
    api.getFriends(authToken).then((data) => {
      setFriendsData({
        incoming: Array.isArray(data?.incoming) ? data.incoming : [],
        outgoing: Array.isArray(data?.outgoing) ? data.outgoing : [],
        friends: Array.isArray(data?.friends) ? data.friends : [],
        private1v1Requests: Array.isArray(data?.private1v1Requests) ? data.private1v1Requests : [],
        private2v2Requests: Array.isArray(data?.private2v2Requests) ? data.private2v2Requests : [],
        online2v2Requests: Array.isArray(data?.online2v2Requests) ? data.online2v2Requests : [],
        acceptedInvites: Array.isArray(data?.acceptedInvites) ? data.acceptedInvites : [],
      });
      setFriendsMessage("");
    }).catch((err) => {
      setFriendsMessage(err?.error || "Could not load friends.");
    }).finally(() => setFriendsLoading(false));
  };

  const respondToFriendRequest = (requestId, action) => {
    playSfx(action === "accept" ? "menu_select" : "menu_back");
    const authToken = getAuthToken();
    if (!authToken) return;
    api.respondFriendRequest(authToken, requestId, action).then(() => {
      setFriendsMessage(action === "accept" ? "Friend request accepted." : "Friend request declined.");
      refreshFriends();
    }).catch((err) => {
      setFriendsMessage(err?.error || "Could not update friend request.");
    });
  };

  const unfriendUser = (friendId, username) => {
    playSfx("menu_back");
    const authToken = getAuthToken();
    if (!authToken) return;
    api.unfriend(authToken, friendId).then(() => {
      setFriendsMessage(`Removed ${username} from your friends.`);
      refreshFriends();
    }).catch((err) => {
      setFriendsMessage(err?.error || "Could not unadd friend.");
    });
  };

  const sendInviteToFriend = (friendId, username, inviteType) => {
    playSfx("menu_select");
    const authToken = getAuthToken();
    if (!authToken) return;
    api.sendGameInvite(authToken, friendId, inviteType).then(() => {
      const label = inviteType === "private1v1" ? "Private 1v1" : inviteType === "private2v2" ? "Private 2v2" : "2v2 Online";
      setFriendsMessage(`${label} request sent to ${username}.`);
      refreshFriends();
    }).catch((err) => {
      setFriendsMessage(err?.error || "Could not send invite.");
    });
  };

  const respondToGameInvite = (inviteId, action) => {
    playSfx(action === "accept" ? "menu_select" : "menu_back");
    const authToken = getAuthToken();
    if (!authToken) return;
    api.respondGameInvite(authToken, inviteId, action).then((data) => {
      const label = data?.inviteType === "private1v1" ? "Private 1v1" : data?.inviteType === "private2v2" ? "Private 2v2" : "2v2 Online";
      if (action === "accept" && data?.inviteType === "private1v1") {
        pendingPrivateInviteRef.current = { inviteId: data.inviteId, inviteType: data.inviteType };
        setFriendsMessage(`${label} accepted. Open Online 1v1 and press Join Private Match.`);
        setMode("online");
        setMenuStep("comingsoon");
      } else if (action === "accept" && (data?.inviteType === "private2v2" || data?.inviteType === "online2v2")) {
        pendingTeamInviteRef.current = { inviteId: data.inviteId, inviteType: data.inviteType };
        setFriendsMessage(`${label} accepted. Open 2v2 Online and press Join Team Queue.`);
        setMode("online2v2");
        setMenuStep("online2v2");
      } else {
        setFriendsMessage(action === "accept" ? `${label} accepted. Match setup is next.` : `${label} declined.`);
      }
      refreshFriends();
    }).catch((err) => {
      setFriendsMessage(err?.error || "Could not update invite.");
    });
  };

  useEffect(() => {
    if (mode !== "friends" || menuStep !== "friends") return;
    refreshFriends();
    const interval = window.setInterval(refreshFriends, 5000);
    return () => window.clearInterval(interval);
  }, [mode, menuStep, token]);

  useEffect(() => {
    const privateInvite = friendsData.acceptedInvites.find((invite) => invite.invite_type === "private1v1");
    if (!privateInvite || pendingPrivateInviteRef.current?.inviteId === privateInvite.id) return;
    pendingPrivateInviteRef.current = { inviteId: privateInvite.id, inviteType: privateInvite.invite_type };
    setFriendsMessage(`Private 1v1 accepted by ${privateInvite.username}. Open Online 1v1 and press Join Private Match.`);
  }, [friendsData.acceptedInvites]);

  useEffect(() => {
    const teamInvite = friendsData.acceptedInvites.find((invite) => invite.invite_type === "private2v2" || invite.invite_type === "online2v2");
    if (!teamInvite || pendingTeamInviteRef.current?.inviteId === teamInvite.id) return;
    pendingTeamInviteRef.current = { inviteId: teamInvite.id, inviteType: teamInvite.invite_type };
    const label = teamInvite.invite_type === "private2v2" ? "Private 2v2" : "2v2 Online";
    setFriendsMessage(`${label} accepted by ${teamInvite.username}. Open 2v2 Online and press Join Team Queue.`);
  }, [friendsData.acceptedInvites]);

  const unlockAudio = () => {
    if (audioUnlockedRef.current) return;
    audioUnlockedRef.current = true;

    const activeName = currentMusicRef.current || ((menuStep === "playing" && !settingsOpen) ? gameConfig.stage || "default" : "menu");
    const audio = musicAudioRef.current[activeName];
    if (audio) audio.play().catch(() => {});
  };

  const normalizeBindKey = (key) => {
    const k = String(key || "").toLowerCase();

    if (k === "spacebar") return " ";
    if (k === " ") return " ";
    if (k.startsWith("arrow")) return k;

    return k;
  };

  const prettyKey = (k) => {
    if (!k) return "";

    const key = normalizeBindKey(k);

    if (key === " ") return "Space";
    if (key === "escape") return "Esc";

    if (key.startsWith("arrow")) {
      return key
        .replace("arrow", "Arrow ")
        .replace("up", "Up")
        .replace("down", "Down")
        .replace("left", "Left")
        .replace("right", "Right");
    }

    return key.length === 1 ? key.toUpperCase() : key;
  };

  const XBOX_INPUT_LABELS = {
    "xbox:a": "A",
    "xbox:b": "B",
    "xbox:x": "X",
    "xbox:y": "Y",
    "xbox:lb": "LB",
    "xbox:rb": "RB",
    "xbox:lt": "LT",
    "xbox:rt": "RT",
    "xbox:view": "View",
    "xbox:menu": "Menu",
    "xbox:left-stick": "Left Stick Press",
    "xbox:right-stick": "Right Stick Press",
    "xbox:dpad-up": "D-Pad Up",
    "xbox:dpad-down": "D-Pad Down",
    "xbox:dpad-left": "D-Pad Left",
    "xbox:dpad-right": "D-Pad Right",
    "xbox:left-stick-left": "Left Stick Left",
    "xbox:left-stick-right": "Left Stick Right",
    "xbox:left-stick-up": "Left Stick Up",
    "xbox:left-stick-down": "Left Stick Down",
    "xbox:right-stick-left": "Right Stick Left",
    "xbox:right-stick-right": "Right Stick Right",
    "xbox:right-stick-up": "Right Stick Up",
    "xbox:right-stick-down": "Right Stick Down",
  };

  const prettyControllerInput = (input) => XBOX_INPUT_LABELS[input] || "Unbound";

  const isBindableKey = (k) => {
    if (!k) return false;

    const blocked = [
      "meta",
      "shift",
      "control",
      "alt",
      "capslock",
      "tab",
      "dead",
      "unidentified",
      "process",
    ];

    return !blocked.includes(k);
  };

  const clearKeyFromBindSet = (bindSet, keyToRemove) => {
    const next = { ...bindSet };

    for (const action of Object.keys(next)) {
      if (next[action] === keyToRemove) {
        next[action] = "";
      }
    }

    return next;
  };

  const clearControllerInputFromBindSet = (bindSet, inputToRemove) => {
    const next = { ...bindSet };

    for (const action of Object.keys(next)) {
      if (next[action] === inputToRemove) {
        next[action] = "";
      }
    }

    return next;
  };

  const applyNewBinding = (player, action, key) => {
    const k = normalizeBindKey(key);
    if (!isBindableKey(k)) return;

    keysPressed.current = {};

    if (player === "p1") {
      setP1Binds((prev) => {
        const next = clearKeyFromBindSet(prev, k);
        next[action] = k;
        return next;
      });

      setP2Binds((prev) => clearKeyFromBindSet(prev, k));
    } else {
      setP2Binds((prev) => {
        const next = clearKeyFromBindSet(prev, k);
        next[action] = k;
        return next;
      });

      setP1Binds((prev) => clearKeyFromBindSet(prev, k));
    }
  };

  const applyNewControllerBinding = (action, input) => {
    if (!input || input === "xbox:menu") return;

    keysPressed.current = {};
    setP1ControllerBinds((prev) => {
      const next = clearControllerInputFromBindSet(prev, input);
      next[action] = input;
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e) => {
      if (!settingsOpen) return;

      const target = listeningForRef.current;
      if (!target) return;
      if (target.type === "controller") return;

      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") {
        e.stopImmediatePropagation();
      }

      if (e.repeat) return;

      const k = normalizeBindKey(e.key);

      if (k === "escape") {
        listeningForRef.current = null;
        setListeningFor(null);
        keysPressed.current = {};
        return;
      }

      if (!isBindableKey(k)) return;

      applyNewBinding(target.player, target.action, k);

      listeningForRef.current = null;
      setListeningFor(null);
      keysPressed.current = {};
    };

    window.addEventListener("keydown", onKey, true);

    return () => {
      window.removeEventListener("keydown", onKey, true);
    };
  }, [settingsOpen]);

  useEffect(() => {
    const buttonTokens = [
      "xbox:a",
      "xbox:b",
      "xbox:x",
      "xbox:y",
      "xbox:lb",
      "xbox:rb",
      "xbox:lt",
      "xbox:rt",
      "xbox:view",
      "xbox:menu",
      "xbox:left-stick",
      "xbox:right-stick",
      "xbox:dpad-up",
      "xbox:dpad-down",
      "xbox:dpad-left",
      "xbox:dpad-right",
    ];
    const axisTokens = [
      "xbox:left-stick-left",
      "xbox:left-stick-right",
      "xbox:left-stick-up",
      "xbox:left-stick-down",
      "xbox:right-stick-left",
      "xbox:right-stick-right",
      "xbox:right-stick-up",
      "xbox:right-stick-down",
    ];
    const allTokens = [...buttonTokens, ...axisTokens];
    const buttonMap = {
      0: "xbox:a",
      1: "xbox:b",
      2: "xbox:x",
      3: "xbox:y",
      4: "xbox:lb",
      5: "xbox:rb",
      6: "xbox:lt",
      7: "xbox:rt",
      8: "xbox:view",
      9: "xbox:menu",
      10: "xbox:left-stick",
      11: "xbox:right-stick",
      12: "xbox:dpad-up",
      13: "xbox:dpad-down",
      14: "xbox:dpad-left",
      15: "xbox:dpad-right",
    };

    const readPressed = () => {
      const gamepads = typeof navigator !== "undefined" && navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
      const gamepad = gamepads.find(Boolean);
      const pressed = {};
      if (!gamepad) return pressed;

      for (const [index, token] of Object.entries(buttonMap)) {
        const button = gamepad.buttons[Number(index)];
        if (button?.pressed || button?.value > 0.5) pressed[token] = true;
      }

      const leftX = gamepad.axes[0] || 0;
      const leftY = gamepad.axes[1] || 0;
      const rightX = gamepad.axes[2] || 0;
      const rightY = gamepad.axes[3] || 0;
      const deadzone = 0.5;

      if (leftX < -deadzone) pressed["xbox:left-stick-left"] = true;
      if (leftX > deadzone) pressed["xbox:left-stick-right"] = true;
      if (leftY < -deadzone) pressed["xbox:left-stick-up"] = true;
      if (leftY > deadzone) pressed["xbox:left-stick-down"] = true;
      if (rightX < -deadzone) pressed["xbox:right-stick-left"] = true;
      if (rightX > deadzone) pressed["xbox:right-stick-right"] = true;
      if (rightY < -deadzone) pressed["xbox:right-stick-up"] = true;
      if (rightY > deadzone) pressed["xbox:right-stick-down"] = true;

      return pressed;
    };

    let frameId = 0;
    let consumeBack = false;
    const tick = () => {
      const pressed = readPressed();
      const previousPressed = previousGamepadPressedRef.current;

      for (const token of allTokens) {
        keysPressed.current[token] = !!pressed[token];
      }

      const target = listeningForRef.current;
      if (!pressed["xbox:b"]) consumeBack=false;
      if (pausedRef.current && pressed["xbox:b"] && !previousPressed["xbox:b"] && target?.type !== "controller") {
        consumeBack=true;
        setSettingsOpen(false);
      }
      if (consumeBack) keysPressed.current["xbox:b"]=false;
      if (target?.type === "controller") {
        const newlyPressed = allTokens.find((token) => token !== "xbox:menu" && pressed[token] && !previousPressed[token]);
        if (newlyPressed) {
          applyNewControllerBinding(target.action, newlyPressed);
          listeningForRef.current = null;
          setListeningFor(null);
          keysPressed.current = {};
        }
      } else if (menuStep === "playing" && pressed["xbox:menu"] && !previousPressed["xbox:menu"]) {
        toggleMatchSettings();
      }
      if (allTokens.some(t => pressed[t] && !previousPressed[t])) {
        const pad = Array.from(navigator.getGamepads?.() || []).find(Boolean);
        deviceRef.current = /playstation|dualshock|dualsense|054c|wireless controller/i.test(pad?.id) ? "ps" : "xbox";
        setPinDevice(deviceRef.current);
      }
      if (allTokens.some(t => !!pressed[t] !== !!previousPressed[t])) inputRef.current?.();

      previousGamepadPressedRef.current = pressed;
      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [mode, menuStep]);

    useEffect(() => {
    if (!document.getElementById("tailwind-script")) {
      const s = document.createElement("script");
      s.id = "tailwind-script";
      s.src = "https://cdn.tailwindcss.com";
      s.onload = () => setManagedTimeout(() => setTailwindLoaded(true), 100);
      document.head.appendChild(s);
    } else {
      setTailwindLoaded(true);
    }
  }, []);

  useEffect(() => {
    document.body.style.background = "#020617";
    document.documentElement.style.background = "#020617";
    document.documentElement.style.minHeight = "100%";
    return () => {
      document.body.style.background = "";
      document.documentElement.style.background = "";
      document.documentElement.style.minHeight = "";
    };
  }, []);

  const primeNewRound = () => { setMoveSlot("p1"); setPins([]); setRestart(n => n+1); };
  useEffect(() => {
    menuStepRef.current = menuStep;
  }, [menuStep]);

  const randPick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const randStage = () => randPick(["default", "recursion", "sky", "hourglass", "bottom"]);
  const FIGHTER_COLORS = ["red", "blue", "green", "black", "white", "purple", "yellow", "orange", "gray"];
  const SECRET_FIGHTER_COLORS = ["brown", "pink"];
  const playerColors = selectionColors(user?.username);
  const offlineColor = getLockedSecretColor(user?.username) || p1Color;
  const LADDER_POOL_COLORS = [...FIGHTER_COLORS, ...SECRET_FIGHTER_COLORS];
  const RAINBOW_COLORS = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#f8fafc"];
  const MONOCHROME_COLORS = ["#020617", "#4b5563", "#9ca3af", "#f8fafc"];
  const TRANSPARENT_COLORS = ["#f8fafc", "#e5e7eb", "#d1d5db", "#cbd5e1"];
  const LADDER_TOTAL_MATCHES = 10;
  const LADDER_SUBBOSS_INDEX = 8;
  const LADDER_BOSS_INDEX = 9;
  const randColor = () => randPick(FIGHTER_COLORS);
  const canUseColor = color => fighterUnlocked(user?.username,color,achievements,user?.wins);
  const lockTextForColor = color => color === "brown"
    ? `Beat the Hard ladder with 5 different fighters (${hardClearCount(achievements)}/5)`
    : color === "pink" ? `Win 50 online matches (${user?.wins || 0}/50)` : "";
  const formatWlrValue = (wins, losses, fallback) => {
    const ratio = typeof fallback !== "undefined" ? Number(fallback) : (Number(wins) || 0) / Math.max(1, Number(losses) || 0);
    return Number.isFinite(ratio) ? ratio.toFixed(2) : "0.00";
  };
  const currentRecord = `${Number(user?.wins) || 0}W - ${Number(user?.losses) || 0}L`;
  const currentWlr = formatWlrValue(user?.wins, user?.losses, userRank?.wlr);

  useEffect(() => {
    if (mode !== "ladder" || !gameOver || matchWinnerText !== "Team 1" || ladderIndex !== LADDER_BOSS_INDEX) return;
    const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("rgb_token") : null);
    if (!authToken || !p1Color || difficulty !== "hard") return;

    const achievementKey = `ladder:${p1Color}:${difficulty}`;
    if (ladderAchievementSentRef.current === achievementKey) return;
    ladderAchievementSentRef.current = achievementKey;

    api.unlockLadderAchievement(authToken, p1Color, difficulty)
      .then(refreshAchievements)
      .catch(() => {});
  }, [mode, gameOver, matchWinnerText, ladderIndex, p1Color, difficulty, token]);

  const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const gameConfig = useMemo(() => {
    const base = {
      mode,
      humans: [],
      ai: [],
      practiceDummy: false,
      ladder: false,
    };

    if (mode === "online2v2") {
      const match = onlineMatchRef.current || {};
      return {
        ...base,
        humans: [
          { slot: "p1", team: 1, color: match.p1Char || p1Color || "red", username: match.p1Username || onlinePlayerNames.p1 || "P1" },
          { slot: "p2", team: 1, color: match.p2Char || p2Color || "blue", username: match.p2Username || onlinePlayerNames.p2 || "P2" },
        ],
        ai: [
          { slot: "ai1", team: 2, color: match.e1Char || opp1Color || "green", dummy: false, aiDifficulty: "medium", username: match.e1Username || "Bot E1" },
          { slot: "ai2", team: 2, color: match.e2Char || opp2Color || "orange", dummy: false, aiDifficulty: "medium", username: match.e2Username || "Bot E2" },
        ],
        difficulty: "medium",
        stage: stage || "default",
      };
    }

    // Online match: construct humans from online-selected colors so the playing canvas initializes
    if (mode === "online") {
      // if p1/p2 colors are set from char-select or match:start, use them; otherwise pick defaults
      const c1 = p1Color || "red";
      const c2 = p2Color || "blue";
      const botMatch = !!onlineMatchRef.current?.bot;
      return {
        ...base,
        humans: [
          { slot: "p1", team: 1, color: c1, username: onlinePlayerNames.p1 },
          ...(botMatch ? [] : [{ slot: "p2", team: 2, color: c2, username: onlinePlayerNames.p2 }]),
        ],
        ai: botMatch ? [{ slot: "ai1", team: 2, color: c2, dummy: false, aiDifficulty: onlineMatchRef.current?.botDifficulty || "medium" }] : [],
        difficulty: onlineMatchRef.current?.botDifficulty || null,
        stage: stage || "default",
      };
    }

    if (mode === "practice") {
      return {
        ...base,
        practiceDummy: true,
        humans: [{ slot: "p1", team: 1, color: offlineColor }],
        ai: [{ slot: "dummy", team: 2, color: opp1Color || randColor(), dummy: true }],
        difficulty: "easy",
        stage: stage || "default",
      };
    }

    if (mode === "single") {
      return {
        ...base,
        humans: [{ slot: "p1", team: 1, color: offlineColor }],
        ai: [{ slot: "ai1", team: 2, color: opp1Color, dummy: false }],
        difficulty: difficulty || "easy",
        stage: stage || "default",
      };
    }

    if (mode === "offline") {
      return {
        ...base,
        humans: [
          { slot: "p1", team: 1, color: offlineColor },
          { slot: "p2", team: 2, color: p2Color },
        ],
        ai: [],
        difficulty: null,
        stage: stage || "default",
      };
    }

    if (mode === "coop") {
      return {
        ...base,
        humans: [
          { slot: "p1", team: 1, color: offlineColor },
          { slot: "p2", team: 1, color: p2Color },
        ],
        ai: [
          { slot: "ai1", team: 2, color: opp1Color, dummy: false },
          { slot: "ai2", team: 2, color: opp2Color, dummy: false },
        ],
        difficulty: difficulty || "easy",
        stage: stage || "default",
      };
    }

    if (mode === "ladder") {
      const idx = ladderIndex;
      const isSubBoss = idx === LADDER_SUBBOSS_INDEX;
      const isLast = idx === LADDER_BOSS_INDEX;

      const oppColor = isLast ? "monochrome" : isSubBoss ? "transparent" : ladderOppOrder[idx] || randPick(LADDER_POOL_COLORS);
      const diffByStep = idx <= 0 ? "easy" : idx <= 3 ? "medium" : "hard";

      return {
        ...base,
        ladder: true,
        humans: [{ slot: "p1", team: 1, color: offlineColor }],
        ai: [{ slot: "ai1", team: 2, color: oppColor, dummy: false }],
        difficulty: isLast ? "hard" : difficulty || diffByStep,
        stage: stage || "default",
        ladderIndex: idx,
      };
    }

    return { ...base, humans: [], ai: [], difficulty: null, stage: "default" };
  }, [mode, offlineColor, p1Color, p2Color, opp1Color, opp2Color, difficulty, stage, ladderIndex, ladderOppOrder, matched, onlinePlayerNames]);

  useEffect(() => {
    const handleUnlock = () => unlockAudio();
    window.addEventListener("pointerdown", handleUnlock, { once: true });
    window.addEventListener("keydown", handleUnlock, { once: true });
    window.addEventListener("touchstart", handleUnlock, { once: true });

    return () => {
      window.removeEventListener("pointerdown", handleUnlock);
      window.removeEventListener("keydown", handleUnlock);
      window.removeEventListener("touchstart", handleUnlock);
    };
  }, [menuStep, settingsOpen, gameConfig.stage, musicReady]);

  useEffect(() => {
    if (fatalScene && menuStep==="playing") {
      stopMusic();
      return () => sfxAudioPoolRef.current.fatal_error?.forEach(audio => audio.pause());
    }
    const nextMusic = menuStep === "playing" && !settingsOpen ? (gameConfig.stage || "default") : "menu";
    playMusic(nextMusic);

    return () => {
      if (currentMusicRef.current && currentMusicRef.current !== nextMusic) stopMusic();
    };
  }, [menuStep, settingsOpen, gameConfig.stage, musicReady, fatalScene]);

  useEffect(() => () => stopMusic(), []);

  const resetAll = () => {
    setInDrill(false);
    setFatalScene(false);
    setGameOver(false);
    setRoundWinnerText(null);
    setMatchWinnerText(null);

    keysPressed.current = {};

    primeNewRound();
  };


  const clearOnlineSession = ({ disconnectSocket = false, keepLobby = true } = {}) => {
    if (forfeitIntervalRef.current) {
      clearInterval(forfeitIntervalRef.current);
      forfeitIntervalRef.current = null;
    }

    onlineMatchRef.current = null;
    remoteRef.current = null;
    onlineReturnScheduledRef.current = false;
    setOnlinePlayerNames({ p1: "", p2: "" });
    setMatched(null);
    setCharSelect(null);
    setQueueing(false);
    setOpponentDisconnected(false);
    setForfeitRemaining(0);

    if (disconnectSocket && socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    if (keepLobby) {
      setMode(mode === "online2v2" ? "online2v2" : "online");
      setMenuStep("idle");
    }
  };


  const sendLeaveForfeit = () => {
    const matchId = onlineMatchRef.current?.matchId;
    const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("rgb_token") : null);
    if (!matchId || !authToken) return;

    const payload = JSON.stringify({ token: authToken, matchId });
    const url = `${apiBaseUrl}/api/match/leave`;

    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }));
        return;
      }
    } catch { /* Continue if browser storage or media is unavailable. */ }

    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  };

  useEffect(() => {
    const handlePageExit = () => {
      if (!onlineMatchRef.current?.matchId) return;
      sendLeaveForfeit();
    };

    window.addEventListener("pagehide", handlePageExit);
    window.addEventListener("beforeunload", handlePageExit);

    return () => {
      window.removeEventListener("pagehide", handlePageExit);
      window.removeEventListener("beforeunload", handlePageExit);
    };
  }, [token]);

  const goHome = () => {
    setLadderExitConfirmOpen(false);
    const hasActiveOnlineMatch = !!onlineMatchRef.current?.matchId || !!charSelect || !!matched;
    if (hasActiveOnlineMatch) {
      sendLeaveForfeit();
      clearOnlineSession({ disconnectSocket: true, keepLobby: false });
    } else if (queueing && socketRef.current) {
      socketRef.current.emit('queue:cancel');
      socketRef.current.disconnect();
      socketRef.current = null;
      setQueueing(false);
      setMatched(null);
    }

    playSfx("menu_back");
    setSettingsOpen(false);
    setListeningFor(null);

    setMode("home");
    setMenuStep("idle");

    setP1Color(null);
    setP2Color(null);
    setOpp1Color(null);
    setOpp2Color(null);
    setDifficulty(null);
    setStage(null);

    setLadderIndex(0);
    setLadderLoss(false);
    setLadderWin(false);
    setLadderOppOrder([]);
    ladderAchievementSentRef.current = "";

    resetAll();
  };

  const startModeFlow = (m) => {
    playSfx("menu_select");
    setLadderExitConfirmOpen(false);
    setMode(m);
    setSettingsOpen(false);
    setListeningFor(null);

    setP1Color(null);
    setP2Color(null);
    setOpp1Color(null);
    setOpp2Color(null);
    setDifficulty(null);
    setStage(null);

    setLadderIndex(0);
    setLadderLoss(false);
    setLadderWin(false);
    setLadderOppOrder([]);
    ladderAchievementSentRef.current = "";

    resetAll();

    if (m === "login") {
      setMenuStep("login");
      return;
    }

    if (m === "online") {
      setMenuStep("comingsoon");
      return;
    }

    if (m === "online2v2") {
      if (!user && !getAuthToken()) {
        setMode("login");
        setMenuStep("login");
        return;
      }
      setMenuStep("comingsoon");
      return;
    }

    if (m === "friends") {
      if (!user && !getAuthToken()) {
        setMode("login");
        setMenuStep("login");
        return;
      }
      refreshFriends();
      setMenuStep("friends");
      return;
    }

    if (m === "achievements") {
      refreshAchievements();
      setMenuStep("achievements");
      return;
    }

    if (m === "single") setMenuStep("p1");
    else if (m === "practice") setMenuStep("p1");
    else if (m === "offline") setMenuStep("p1");
    else if (m === "coop") setMenuStep("p1");
    else if (m === "ladder") setMenuStep("p1");
    else setMenuStep("idle");
  };

  const proceedAfterP1 = () => {
    if (mode === "single") setMenuStep("opp1");
    else if (mode === "practice") setMenuStep("opp1");
    else if (mode === "offline") setMenuStep("p2");
    else if (mode === "coop") setMenuStep("p2");
    else if (mode === "ladder") setMenuStep("difficulty");
  };

  const proceedAfterOpp1 = () => {
    if (mode === "single") setMenuStep("difficulty");
    else if (mode === "practice") setMenuStep("stage");
    else if (mode === "coop") setMenuStep("opp2");
  };

  const proceedAfterOpp2 = () => {
    if (mode === "coop") setMenuStep("difficulty");
  };

  const proceedAfterP2 = () => {
    if (mode === "offline") setMenuStep("stage");
    else if (mode === "coop") setMenuStep("opp1");
  };

  const proceedAfterDifficulty = () => {
    if (mode === "ladder") {
      setStage(randStage());
      setMenuStep("playing");
      resetAll();
    } else {
      setMenuStep("stage");
    }
  };

  const proceedAfterStage = () => {
    setMenuStep("playing");
    resetAll();
  };

  useArena(tailwindLoaded && menuStep === "playing", gameConfig, restart, {
    canvasRef,keysPressed,pausedRef,deviceRef,trainingRef,onlineMatchRef,remoteRef,
    p1BindsRef,p2BindsRef,p1ControllerBindsRef,practiceRefreshRef,fightersRef,
    inputRef,socketRef,listeningForRef,
  }, {
    outfits, username:user?.username, achievements, playSfx, openSettings:toggleMatchSettings, setPinDevice,
    display: state => {
      const over = state.phase === "over";
      setFatalScene(!!state.fatal);
      if (state.fatal) setSettingsOpen(false);
      setInDrill(!!state.drill);
      setGameOver(over || state.phase === "round");
      setMatchWinnerText(over ? "Team " + state.winner : null);
      setRoundWinnerText(state.winner ? "Team " + state.winner + " won the round" : "Draw");
      if (over && mode==="ladder" && ladderIndex===LADDER_BOSS_INDEX && state.winner===1) {
        setLadderWin(true);
        setMenuStep("ladder_result");
      }
      if (over) { setPins([]); setSettingsOpen(false); }
    }
  });

  if (!tailwindLoaded) return <div style={{ padding: 20, textAlign: "center" }}>Loading…</div>;

  const CharSelectModal = () => {
    if (!charSelect) return null;
    const matchId = charSelect.matchId || (matched && matched.matchId) || (onlineMatchRef.current && onlineMatchRef.current.matchId);
    const lockedSecretColor = charSelect.lockedSecretColor || getLockedSecretColor(user?.username);
    const lockedSecretName = lockedSecretColor === "monochrome" ? "Monochrome" : lockedSecretColor === "transparent" ? "Transparent" : "Rainbow";
    return (
      <div className="fixed inset-0 bg-black/10 backdrop-blur-[2px] z-50 flex items-start justify-center overflow-y-auto px-3 py-3 sm:py-6">
        <div className="bg-white/95 rounded-2xl p-4 sm:p-6 max-w-4xl w-full mx-auto shadow-2xl">
          <h3 className="text-xl mb-3">Character Select — {Math.ceil((charSelect.timeLeft || 20000) / 1000)}s</h3>
          {lockedSecretColor ? (
            <div className="rounded-3xl border border-gray-300 bg-gray-50 p-5 sm:p-8 text-center">
              <div className="text-3xl font-light text-gray-900 mb-2">{lockedSecretName} selected</div>
              <div className="text-sm text-gray-600 font-light">This username is locked into the secret {lockedSecretName} fighter.</div>
            </div>
          ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
            {playerColors.map((c) => {
              const locked = !canUseColor(c);
              return (
              <ColorCard
                key={c}
                color={c}
                selected={charSelect.me === c}
                onClick={() => {
                  if (locked) return;
                  if (!socketRef.current) return;
                  setCharSelect((prev) => prev ? { ...prev, me: c } : prev);
                  try {
                    const slot = matched?.slot || onlineMatchRef.current?.slot;
                    const side = matched?.side || (onlineMatchRef.current && onlineMatchRef.current.side) || 'left';
                    if (slot === "p2") setP2Color(c);
                    else if (side === 'left') setP1Color(c);
                    else setP2Color(c);
                  } catch { /* Optional UI update. */ }
                  socketRef.current.emit('char:selected', { matchId, character: c });
                }}
                locked={locked}
                lockText={lockTextForColor(c)}
              />
            );
            })}
          </div>
          )}
          <div className="mt-5">
            <div className="text-sm text-gray-600 mb-2">Map Vote — required</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {ONLINE_STAGE_CHOICES.map((stageChoice) => (
                <button
                  key={stageChoice.key}
                  onClick={() => sendOnlineMapVote(stageChoice.key)}
                  className={`rounded-xl border px-3 py-3 text-sm transition ${
                    charSelect.map === stageChoice.key
                      ? "bg-gray-900 text-white border-gray-900"
                      : "bg-white text-gray-800 border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  {stageChoice.name}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-4 text-sm text-gray-600">
            Opponent: {matched?.opponent?.username} {charSelect.opponent ? `(selected: ${charSelect.opponent})` : ''}
            {charSelect.opponentMap ? " • map voted" : ""}
          </div>
        </div>
      </div>
    );
  };

  const OpponentDisconnectedBanner = () => {
    if (!opponentDisconnected) return null;
    return (
      <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-yellow-100 border border-yellow-300 text-yellow-900 rounded-xl px-4 py-3">
        <div className="flex items-center gap-4">
          <div>Opponent disconnected. Auto-forfeit in {Math.ceil(forfeitRemaining/1000)}s</div>
        </div>
      </div>
    );
  };

  const GlobalSettingsButton = () => {
    const buttonStyle = "bg-white/95 border border-gray-300 rounded-xl px-4 py-2 hover:bg-white shadow-sm text-sm font-medium text-gray-900";
    return (
      <div className={`fixed right-6 z-40 flex gap-2 ${menuStep === "playing" ? "bottom-2" : "top-6"}`}>
        {menuStep === "playing" && <button className={buttonStyle} onClick={toggleMatchSettings}>Move List</button>}
        <button className={buttonStyle} onClick={() => { setSettingsTab("keyboard"); setSettingsOpen(true); }}>
          Settings
        </button>
      </div>
    );
  };

  const MovesModal = () => {
    if (!settingsOpen || settingsTab !== "moves") return null;
    const match = onlineMatchRef.current;
    const slot = localSlot(match);
    const players = fightersRef.current.filter(f => match ? f.id===slot : f.human);
    const device = deviceRef.current;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="absolute inset-0 bg-black/40" onClick={() => setSettingsOpen(false)} />
        <div role="dialog" aria-label="Move List" className="relative bg-white rounded-3xl w-[920px] max-w-[94vw] max-h-[90vh] overflow-y-auto p-8">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-semibold">Move List</h2>
            <button className="rounded-xl px-4 py-2 border hover:bg-gray-50" onClick={() => setSettingsOpen(false)}>Close</button>
          </div>
          {players.length>0 && <MoveList
            players={players} device={device} pins={visiblePins(pins,match)} setPins={setPins}
            selectedSlot={match ? slot : moveSlot} onSelect={setMoveSlot}
            bindings={[device==="keyboard" ? p1Binds : p1ControllerBinds, p2Binds]}
            training={mode==="practice" && training}
            onTrain={changes => {
              trainingRef.current = {...trainingRef.current,...changes};
              setTraining(trainingRef.current);
            }}
          />}
        </div>
      </div>
    );
  };

  const SettingsModal = () => {
    if (!settingsOpen || settingsTab === "moves") return null;
    const match = onlineMatchRef.current;
    const Row = ({ title, player, action, currentKey }) => {
      const active =
        (!listeningFor?.type || listeningFor?.type === "keyboard") &&
        listeningFor?.player === player &&
        listeningFor?.action === action;

      return (
        <div
          className={`flex items-center justify-between gap-3 p-4 rounded-2xl border transition ${
            active
              ? "border-gray-900 bg-gray-100"
              : "border-gray-100 bg-white"
          }`}
        >
          <div>
            <div className="text-sm text-gray-900 font-light">{title}</div>
            <div className="text-xs text-gray-500 font-light mt-1">
              Current:{" "}
              <span className="font-medium text-gray-700">
                {prettyKey(currentKey) || "Unbound"}
              </span>
            </div>
          </div>

          <button
            type="button"
            className={`rounded-2xl px-4 py-2 border transition text-sm font-light ${
              active
                ? "border-gray-900 bg-gray-900 text-white"
                : "border-gray-200 hover:bg-gray-50 text-gray-800"
            }`}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();

              keysPressed.current = {};

              if (active) {
                listeningForRef.current = null;
                setListeningFor(null);
              } else {
                const next = { type: "keyboard", player, action };
                listeningForRef.current = next;
                setListeningFor(next);
              }
            }}
          >
            {active ? "Listening..." : "Change"}
          </button>
        </div>
      );
    };

    const ControllerRow = ({ title, action, currentInput }) => {
      const active = listeningFor?.type === "controller" && listeningFor?.action === action;

      return (
        <div
          className={`flex items-center justify-between gap-3 p-4 rounded-2xl border transition ${
            active
              ? "border-orange-600 bg-orange-50"
              : "border-gray-100 bg-white"
          }`}
        >
          <div>
            <div className="text-sm text-gray-900 font-light">{title}</div>
            <div className="text-xs text-gray-500 font-light mt-1">
              Current:{" "}
              <span className="font-medium text-gray-700">
                {prettyControllerInput(currentInput)}
              </span>
            </div>
          </div>

          <button
            type="button"
            className={`rounded-2xl px-4 py-2 border transition text-sm font-light ${
              active
                ? "border-orange-600 bg-orange-600 text-white"
                : "border-gray-200 hover:bg-gray-50 text-gray-800"
            }`}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();

              keysPressed.current = {};

              if (active) {
                listeningForRef.current = null;
                setListeningFor(null);
              } else {
                const next = { type: "controller", player: "p1", action };
                listeningForRef.current = next;
                setListeningFor(next);
              }
            }}
          >
            {active ? "Listening..." : "Change"}
          </button>
        </div>
      );
    };

    const renderPlayerRows = (player, binds) => (
      <>
        <Row title="Move Left" player={player} action="moveLeft" currentKey={binds.moveLeft} />
        <Row title="Move Right" player={player} action="moveRight" currentKey={binds.moveRight} />
        <Row title="Jump" player={player} action="jump" currentKey={binds.jump} />
        <Row title="Duck" player={player} action="duck" currentKey={binds.duck} />
        <Row title="Block" player={player} action="block" currentKey={binds.block} />
        {["attack1","attack2","attack3","attack4","throw","breaker"].map(action =>
          <Row key={action} title={ACTION_LABELS[action]} player={player} action={action} currentKey={binds[action]} />)}
      </>
    );

    const renderControllerRows = (binds) => (
      <>
        <ControllerRow title="Move Left" action="moveLeft" currentInput={binds.moveLeft} />
        <ControllerRow title="Move Right" action="moveRight" currentInput={binds.moveRight} />
        <ControllerRow title="Jump" action="jump" currentInput={binds.jump} />
        <ControllerRow title="Duck" action="duck" currentInput={binds.duck} />
        <ControllerRow title="Block" action="block" currentInput={binds.block} />
        {["attack1","attack2","attack3","attack4","throw","breaker"].map(action =>
          <ControllerRow key={action} title={ACTION_LABELS[action]} action={action} currentInput={binds[action]} />)}
      </>
    );

    const listeningLabel = listeningFor
      ? `${listeningFor.type === "controller" ? "Player 1 Controller" : listeningFor.player === "p1" ? "Player 1" : "Player 2"} ${
          ACTION_LABELS[listeningFor.action] || listeningFor.action
        }`
      : "";

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div
          className="absolute inset-0 bg-black/30"
          onClick={() => {
            listeningForRef.current = null;
            setListeningFor(null);
            setSettingsOpen(false);
            keysPressed.current = {};
          }}
        />

        <div className="relative bg-white rounded-3xl w-[920px] max-w-[94vw] max-h-[90vh] overflow-y-auto p-8 border border-gray-200">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-2xl font-light text-gray-900">Settings</div>
              <div className="text-sm text-gray-500 font-light mt-1">
                {menuStep === "playing" ? (match ? "Match in progress" : "Paused") : "Audio + keybinds"}
              </div>
            </div>

            <button
              type="button"
              className="rounded-2xl px-4 py-2 border border-gray-200 hover:bg-gray-50 transition text-sm font-light"
              onClick={() => {
                listeningForRef.current = null;
                setListeningFor(null);
                setSettingsOpen(false);
                keysPressed.current = {};
              }}
            >
              Close
            </button>
          </div>

          {listeningFor && (
            <div className="mt-4 rounded-2xl border border-gray-900 bg-gray-50 p-4 text-sm font-light text-gray-800">
              {listeningFor.type === "controller"
                ? "Press a controller button or move a stick for "
                : "Press a key for "}
              <span className="font-medium text-gray-900">{listeningLabel}</span>.
              <span className="text-gray-500">
                {listeningFor.type === "controller" ? " Click Change again to cancel." : " Esc cancels."}
              </span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {[
              ["keyboard", "Keyboard + Audio"],
              ["controller", "Controller (P1)"],
            ].map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                className={`rounded-2xl px-4 py-2 border transition text-sm font-light ${
                  settingsTab === tab
                    ? "border-gray-900 bg-gray-900 text-white"
                    : "border-gray-200 hover:bg-gray-50 text-gray-800"
                }`}
                onClick={() => {
                  listeningForRef.current = null;
                  setListeningFor(null);
                  keysPressed.current = {};
                  setSettingsTab(tab);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {settingsTab === "keyboard" && (
            <>
              <div className="mt-6 rounded-3xl border border-gray-200 bg-gray-50 p-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-light text-gray-700">Music</div>
                    <div className="text-xs text-gray-500 font-light mt-1">Music volume</div>
                  </div>
                  <div className="text-sm font-medium text-gray-800 w-10 text-right">{musicVolume}</div>
                </div>

                <div className="px-[10px]">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="10"
                    value={musicVolume}
                    onInput={(e) => {
                      const next = Math.max(0, Math.min(100, Math.round(Number(e.target.value) / 10) * 10));
                      setMusicVolume(next);
                    }}
                    onChange={(e) => {
                      const next = Math.max(0, Math.min(100, Math.round(Number(e.target.value) / 10) * 10));
                      setMusicVolume(next);
                    }}
                    className="audio-step-slider mt-4 w-full cursor-pointer"
                    style={{ "--fill": `${musicVolume}%` }}
                  />
                </div>

                <div className="mt-6 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-light text-gray-700">SFX</div>
                    <div className="text-xs text-gray-500 font-light mt-1">Sound effects volume</div>
                  </div>
                  <div className="text-sm font-medium text-gray-800 w-10 text-right">{sfxVolume}</div>
                </div>

                <div className="px-[10px]">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="10"
                    value={sfxVolume}
                    onInput={(e) => {
                      const next = Math.max(0, Math.min(100, Math.round(Number(e.target.value) / 10) * 10));
                      setSfxVolume(next);
                    }}
                    onChange={(e) => {
                      const next = Math.max(0, Math.min(100, Math.round(Number(e.target.value) / 10) * 10));
                      setSfxVolume(next);
                    }}
                    className="audio-step-slider mt-4 w-full cursor-pointer"
                    style={{ "--fill": `${sfxVolume}%` }}
                  />
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-3">
                  <div className="text-sm font-light text-gray-700">Player 1</div>
                  {renderPlayerRows("p1", p1Binds)}
                </div>

                <div className="space-y-3">
                  <div className="text-sm font-light text-gray-700">Player 2</div>
                  {renderPlayerRows("p2", p2Binds)}
                </div>
              </div>
            </>
          )}

          {settingsTab === "controller" && (
            <div className="mt-6 rounded-3xl border border-orange-100 bg-orange-50/40 p-5">
              <div>
                <div className="text-sm font-light text-gray-800">Player 1 Controller</div>
                <div className="text-xs text-gray-500 font-light mt-1">
                  Standard gamepad layout. Player 2 uses the keyboard.
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                {renderControllerRows(p1ControllerBinds)}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              className="rounded-2xl px-4 py-2 border border-gray-200 hover:bg-gray-50 transition text-sm font-light"
              onClick={() => {
                listeningForRef.current = null;
                setListeningFor(null);
                keysPressed.current = {};
                setP1Binds(DEFAULT_P1);
                setP2Binds(DEFAULT_P2);
                setP1ControllerBinds(DEFAULT_P1_CONTROLLER);
                setMusicVolume(50);
                setSfxVolume(50);
              }}
            >
              Reset Defaults
            </button>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={toggleFullscreen}
                className="bg-white/80 backdrop-blur border border-gray-200 rounded-2xl px-5 py-3 hover:bg-white transition"
              >
                <span className="text-sm text-gray-800 font-light">
                  {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                </span>
              </button>

              <button
                type="button"
                className="rounded-2xl px-4 py-2 border border-gray-200 hover:bg-gray-50 transition text-sm font-light"
                onClick={() => {
                  listeningForRef.current = null;
                  setListeningFor(null);
                  setSettingsOpen(false);
                  keysPressed.current = {};
                  goHome();
                }}
              >
                Return to Home
              </button>
            </div>
          </div>

          <div className="mt-4 text-xs text-gray-500 font-light">
            {settingsTab === "controller"
              ? "Tip: Connect a controller, click Change, then press a button or move a stick. Controller binds only affect Player 1."
              : "Tip: Click Change, press one key, and it will automatically save. Duplicate keys are removed from the other player so controls do not overlap."}
          </div>
        </div>
      </div>
    );
  };

  const Layout = ({ children }) => (
    <div
      className="min-h-screen flex items-center justify-center p-12 relative overflow-hidden"
      style={{
        fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "Helvetica Neue", Arial, sans-serif',
        backgroundImage: `linear-gradient(rgba(2, 6, 23, 0.35), rgba(2, 6, 23, 0.45)), url(${homepageUrl})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
        backgroundColor: "#020617",
      }}
    >
      <GlobalSettingsButton />
      <OpponentDisconnectedBanner />
      <SettingsModal />
      {children}
    </div>
  );

  const PasswordResetPanel = () => {
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [message, setMessage] = useState("");
    const [saving, setSaving] = useState(false);

    const submit = (event) => {
      event.preventDefault();
      playSfx("menu_select");
      const authToken = getAuthToken();
      if (!authToken || saving) return;
      if (!currentPassword || !newPassword || !confirmPassword) {
        setMessage("Fill out all password fields.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setMessage("New passwords do not match.");
        return;
      }

      setSaving(true);
      setMessage("");
      api.resetPassword(authToken, currentPassword, newPassword).then(() => {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setPasswordResetOpen(false);
        goHome();
      }).catch((err) => {
        setMessage(err?.error || `Could not reset password${err?.status ? ` (${err.status})` : ""}.`);
      }).finally(() => setSaving(false));
    };

    return (
      <form onSubmit={submit} className="mx-auto mt-5 max-w-md text-left border border-gray-200 rounded-2xl p-5 space-y-3">
        <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Current password" autoComplete="current-password" className="w-full rounded-xl border border-gray-200 px-4 py-3 text-gray-900" />
        <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password" autoComplete="new-password" className="w-full rounded-xl border border-gray-200 px-4 py-3 text-gray-900" />
        <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirm new password" autoComplete="new-password" className="w-full rounded-xl border border-gray-200 px-4 py-3 text-gray-900" />
        {message && <div className="text-sm text-red-600">{message}</div>}
        <button type="submit" disabled={saving} className="w-full bg-green-600 text-white rounded-2xl px-6 py-3 disabled:opacity-60">{saving ? "Updating..." : "Update Password"}</button>
      </form>
    );
  };

  const FriendAddForm = () => {
    const [username, setUsername] = useState("");
    const [sending, setSending] = useState(false);

    const submit = (event) => {
      event.preventDefault();
      playSfx("menu_select");
      const authToken = getAuthToken();
      const cleanUsername = username.trim();
      if (!authToken || !cleanUsername || sending) return;

      setSending(true);
      api.sendFriendRequest(authToken, cleanUsername).then((data) => {
        setUsername("");
        setFriendsMessage(`Friend request sent to ${data?.username || "player"}.`);
        refreshFriends();
      }).catch((err) => {
        setFriendsMessage(err?.error || "Could not send friend request.");
      }).finally(() => setSending(false));
    };

    return (
      <form onSubmit={submit} className="flex gap-2">
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" autoComplete="off" className="min-w-0 flex-1 rounded-xl border border-gray-200 px-4 py-3 text-gray-900" />
        <button type="submit" disabled={sending} className="rounded-xl bg-gray-900 text-white px-4 py-3 disabled:opacity-60">{sending ? "Sending" : "Send"}</button>
      </form>
    );
  };

  const ColorCard = ({ color, selected, onClick, locked = false, lockText = "" }) => {
    const glow =
      color === "red"
        ? "rgba(239, 68, 68, 0.2)"
        : color === "blue"
        ? "rgba(59, 130, 246, 0.2)"
        : color === "green"
        ? "rgba(34, 197, 94, 0.2)"
        : color === "white"
        ? "rgba(17, 24, 39, 0.12)"
        : color === "purple"
        ? "rgba(168, 85, 247, 0.22)"
        : color === "yellow"
        ? "rgba(250, 204, 21, 0.24)"
        : color === "orange"
        ? "rgba(249, 115, 22, 0.22)"
        : color === "gray"
        ? "rgba(107, 114, 128, 0.22)"
        : color === "brown"
        ? "rgba(146, 64, 14, 0.24)"
        : color === "pink"
        ? "rgba(236, 72, 153, 0.24)"
        : "rgba(31, 41, 55, 0.2)";

    const border =
      color === "red"
        ? "#ef4444"
        : color === "blue"
        ? "#3b82f6"
        : color === "green"
        ? "#22c55e"
        : color === "white"
        ? "#111827"
        : color === "purple"
        ? "#a855f7"
        : color === "yellow"
        ? "#ca8a04"
        : color === "orange"
        ? "#f97316"
        : color === "gray"
        ? "#6b7280"
        : color === "brown"
        ? "#92400e"
        : color === "pink"
        ? "#ec4899"
        : "#1f2937";

    return (
      <button
        onClick={locked ? undefined : onClick}
        disabled={locked}
        className={`group relative bg-white border rounded-3xl p-10 transition-all duration-150 ${
          locked ? "opacity-70 cursor-not-allowed" : "hover:scale-[0.98] active:scale-95"
        }`}
        style={{
          boxShadow: selected ? `0 15px 40px ${glow}` : "0 10px 30px rgba(0, 0, 0, 0.05)",
          borderColor: selected ? border : "#f3f4f6",
        }}
      >
        <div className="mb-6">
          <svg viewBox="0 0 90 100" className="w-24 h-32 mx-auto" aria-hidden="true">
            <defs>
              <linearGradient id={'swatch-'+color} x2="0" y2="1">
                {(color==="rainbow"?RAINBOW_COLORS:color==="monochrome"?MONOCHROME_COLORS:TRANSPARENT_COLORS)
                  .map((hex,i,colors)=><stop key={hex} offset={i/(colors.length-1)} stopColor={hex} />)}
              </linearGradient>
            </defs>
            {["#10172a", ["rainbow","monochrome","transparent"].includes(color) ? 'url(#swatch-'+color+')' : color==="white" ? "#fff" : border].map((stroke,i)=>(
              <g key={i} fill={stroke} stroke={stroke} strokeWidth={i?10:14} strokeLinecap="round" strokeLinejoin="round">
                <path d="M43 32 L39 60 L24 74 L17 90 M39 60 L58 71 L65 90 M44 33 L29 48 L26 30 M44 36 L57 49 L72 34" fill="none"/>
                <circle cx="47" cy="19" r="8"/>
              </g>
            ))}
            <path d="M49 17 L56 20" stroke={color==="white" ? "#111827" : "#fff"} strokeWidth="3"/>
          </svg>
        </div>
        <h2 className="text-2xl font-light text-gray-900 mb-2 capitalize">{color}</h2>
        {locked && (
          <div className="absolute inset-x-4 bottom-4 rounded-2xl bg-gray-900/90 text-white text-[11px] font-light px-3 py-2">
            {lockText}
          </div>
        )}
      </button>
    );
  };

  const Medal = ({ filled, color, label }) => (
    <div className="flex flex-col items-center gap-1">
      <div
        className={`w-8 h-8 rounded-full border-2 ${filled ? "" : "bg-white border-gray-300"}`}
        style={filled ? { background: color, borderColor: color, boxShadow: `0 0 16px ${color}` } : {}}
        title={label}
      />
      <div className="text-[10px] text-gray-500 font-light">{label}</div>
    </div>
  );

  const AchievementScreen = () => {
    const hasAchievement = (key) => achievements.includes(key);
    const onlineWins = Number(user?.wins) || 0;

    return (
      <Layout>
        <div className="bg-white rounded-3xl p-10 text-center max-w-5xl w-full border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-5xl font-light text-gray-900 mb-3">Achievements</h1>
          {!user ? (
            <>
              <p className="text-lg font-light text-gray-600 mb-8">Sign in from the Login tab to view and earn achievements.</p>
              <button onClick={goHome} className="rounded-2xl px-6 py-3 bg-gray-900 text-white">Return Home</button>
            </>
          ) : (
            <>
              <p className="text-sm font-light text-gray-500 mb-4">Logged in as {user.username}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8 text-sm">
                <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3">
                  <div className="text-gray-500 font-light">Record</div>
                  <div className="text-gray-900">{currentRecord}</div>
                </div>
                <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3">
                  <div className="text-gray-500 font-light">Wins Rank</div>
                  <div className="text-gray-900">#{userRank?.winsRank || "?"} · {Number(user?.wins) || 0} wins</div>
                </div>
                <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3">
                  <div className="text-gray-500 font-light">WLR Rank</div>
                  <div className="text-gray-900">#{userRank?.wlrRank || "?"} · {currentWlr} WLR</div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-left">
                {["brown","pink"].map(color => (
                  <div key={color} className="rounded-3xl border border-gray-100 bg-gray-50 p-5">
                    <div className="text-lg capitalize">{color}</div>
                    <div className="text-sm text-gray-600">{canUseColor(color) ? "Unlocked" : lockTextForColor(color)}</div>
                  </div>
                ))}
                {LADDER_POOL_COLORS.map((color) => (
                  <div key={color} className="rounded-3xl border border-gray-100 bg-gray-50 p-5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-lg text-gray-900 font-light capitalize">{color} Ladder</div>
                      <div className="text-xs text-gray-500 font-light">Beat the hard ladder with {color} for Fatal Error II</div>
                    </div>
                    <div className="flex gap-3">
                      <Medal filled={hasAchievement(`ladder:${color}:hard`)} color="#facc15" label="Hard" />
                    </div>
                  </div>
                ))}
                <div className="rounded-3xl border border-gray-100 bg-gray-50 p-5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-lg text-gray-900 font-light">Online Wins</div>
                    <div className="text-xs text-gray-500 font-light">{onlineWins} wins earned</div>
                  </div>
                  <div className="flex gap-3">
                    <Medal filled={onlineWins >= 1} color="#cd7f32" label="1" />
                    <Medal filled={onlineWins >= 10} color="#9ca3af" label="10" />
                    <Medal filled={onlineWins >= 50} color="#facc15" label="50" />
                  </div>
                </div>
                <div className="rounded-3xl border border-gray-100 bg-gray-50 p-5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-lg text-gray-900 font-light">Rainbow Slayer</div>
                    <div className="text-xs text-gray-500 font-light">Beat Rainbow in 1v1 Online</div>
                  </div>
                  <div
                    className={`text-4xl ${hasAchievement("online:rainbow") ? "" : "grayscale opacity-25"}`}
                    style={hasAchievement("online:rainbow") ? { filter: "drop-shadow(0 0 12px rgba(168,85,247,0.8))" } : {}}
                  >
                    🌟
                  </div>
                </div>
              </div>
              <button onClick={goHome} className="mt-8 rounded-2xl px-6 py-3 bg-gray-900 text-white">Return Home</button>
            </>
          )}
        </div>
      </Layout>
    );
  };

  if (menuStep === "achievements") {
    return <AchievementScreen />;
  }

  if (mode === "friends" && menuStep === "friends") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-8 max-w-6xl w-full border border-black/5 text-gray-900" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <div className="flex items-start justify-between gap-4 mb-8">
            <div>
              <h1 className="text-5xl font-light">Friends List</h1>
              <p className="text-gray-500 mt-2">Signed in as <strong>{user?.username}</strong></p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => { playSfx("menu_select"); refreshFriends(); }} className="rounded-2xl px-5 py-3 bg-gray-900 text-white">Refresh</button>
              <button onClick={goHome} className="rounded-2xl px-5 py-3 bg-gray-200 text-gray-900">Return Home</button>
            </div>
          </div>

          {friendsMessage && <div className="mb-5 rounded-2xl bg-gray-100 px-5 py-3 text-sm text-gray-700">{friendsMessage}</div>}
          {friendsLoading && <div className="mb-5 text-sm text-gray-500">Loading friends...</div>}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            <section className="rounded-3xl border border-gray-100 p-5">
              <h2 className="text-2xl font-light mb-4">Inbox</h2>
              {friendsData.incoming.length === 0 ? (
                <p className="text-sm text-gray-500">No friend requests.</p>
              ) : friendsData.incoming.map((request) => (
                <div key={request.id} className="flex items-center justify-between gap-3 border-t border-gray-100 py-3">
                  <span>{request.username}</span>
                  <div className="flex gap-2">
                    <button onClick={() => { playSfx("menu_select"); respondToFriendRequest(request.id, "accept"); }} className="rounded-xl bg-green-600 text-white px-3 py-2 text-sm">Accept</button>
                    <button onClick={() => { playSfx("menu_back"); respondToFriendRequest(request.id, "decline"); }} className="rounded-xl bg-red-600 text-white px-3 py-2 text-sm">Decline</button>
                  </div>
                </div>
              ))}
            </section>

            <section className="rounded-3xl border border-gray-100 p-5">
              <h2 className="text-2xl font-light mb-4">Add</h2>
              <FriendAddForm />
              {friendsData.outgoing.length > 0 && (
                <div className="mt-4 text-sm text-gray-500">Pending: {friendsData.outgoing.map((request) => request.username).join(", ")}</div>
              )}
            </section>

            <section className="rounded-3xl border border-gray-100 p-5">
              <h2 className="text-2xl font-light mb-4">Friends</h2>
              {friendsData.friends.length === 0 ? (
                <p className="text-sm text-gray-500">No friends added yet.</p>
              ) : friendsData.friends.map((friend) => (
                <div key={friend.id} className="border-t border-gray-100 py-3">
                  <div className="font-medium">{friend.username}</div>
                  <div className="text-xs text-gray-500 mb-2">{friend.wins || 0}W - {friend.losses || 0}L</div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => { playSfx("menu_select"); sendInviteToFriend(friend.id, friend.username, "private1v1"); }} className="rounded-xl bg-blue-600 text-white px-3 py-2 text-sm">Private 1v1</button>
                    <button onClick={() => { playSfx("menu_select"); sendInviteToFriend(friend.id, friend.username, "private2v2"); }} className="rounded-xl bg-purple-600 text-white px-3 py-2 text-sm">Private 2v2</button>
                    <button onClick={() => { playSfx("menu_select"); sendInviteToFriend(friend.id, friend.username, "online2v2"); }} className="rounded-xl bg-green-600 text-white px-3 py-2 text-sm">Invite 2v2 Online</button>
                    <button onClick={() => { playSfx("menu_back"); unfriendUser(friend.id, friend.username); }} className="rounded-xl bg-red-600 text-white px-3 py-2 text-sm">Unadd</button>
                  </div>
                </div>
              ))}
            </section>

            {[
              ["Private 1v1 Request", friendsData.private1v1Requests],
              ["Private 2v2 Request", friendsData.private2v2Requests],
              ["2v2 Online Request", friendsData.online2v2Requests],
            ].map(([title, requests]) => (
              <section key={title} className="rounded-3xl border border-gray-100 p-5">
                <h2 className="text-2xl font-light mb-4">{title}</h2>
                {requests.length === 0 ? (
                  <p className="text-sm text-gray-500">No active requests.</p>
                ) : requests.map((request) => (
                  <div key={request.id} className="flex items-center justify-between gap-3 border-t border-gray-100 py-3">
                    <span>{request.username}</span>
                    <div className="flex gap-2">
                      <button onClick={() => { playSfx("menu_select"); respondToGameInvite(request.id, "accept"); }} className="rounded-xl bg-green-600 text-white px-3 py-2 text-sm">Accept</button>
                      <button onClick={() => { playSfx("menu_back"); respondToGameInvite(request.id, "decline"); }} className="rounded-xl bg-red-600 text-white px-3 py-2 text-sm">Decline</button>
                    </div>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      </Layout>
    );
  }

  if (mode === "online2v2" && menuStep === "online2v2") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-10 text-center max-w-3xl w-full border border-black/5 text-gray-900" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-5xl font-light mb-4">2v2 Online</h1>
          <p className="text-gray-500 mb-6">Invite a friend from the Friends List, then queue together as a team.</p>
          <div className="flex justify-center gap-3 flex-wrap">
            <button onClick={() => startModeFlow("friends")} className="bg-gray-900 text-white rounded-2xl px-6 py-3">Open Friends List</button>
            <button onClick={goHome} className="bg-gray-200 text-gray-900 rounded-2xl px-6 py-3">Return Home</button>
          </div>
        </div>
      </Layout>
    );
  }

  if (mode === "customize") return Layout({children:
    <Customize username={user?.username} token={token} achievements={achievements} outfits={outfits}
      onSave={(color,outfit)=>setWardrobe({token,outfits:{...outfits,[color]:outfit}})} onExit={goHome}/>
  });

  if (mode === "home") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-12 text-center max-w-7xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <div className="mb-4 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <img src={rgbLogoUrl} alt="RGB Fighters logo" className="h-16 w-16 object-contain sm:h-20 sm:w-20" />
            <h1 className="text-6xl font-light text-gray-900">RGB Fighters</h1>
          </div>
          <p className="text-4xl font-light text-gray-500 mb-12">Choose a Mode</p>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {[
              { key: "login", title: "Login", desc: user ? `Signed in as ${user.username}` : "Sign in for online and achievements" },
              { key: "practice", title: "Practice", desc: "100-HP dummy (KO disappears) + Refresh button" },
              { key: "single", title: "Single Player", desc: "Fight an AI (best of 3)" },
              { key: "coop", title: "Multi Player", desc: "2v2: P1+P2 vs AI team (pick both enemies)" },
              { key: "ladder", title: "Ladder", desc: "Face all the colors" },
              { key: "offline", title: "1v1 Offline", desc: "Local PvP (P1 vs P2)" },
              { key: "online", title: "1v1 Online", desc: "Play against real players online" },
              // { key: "online2v2", title: "2v2 Online", desc: "Invite a friend and queue as a team" },
                //  { key: "friends", title: "Friends List", desc: "Requests, friends, and private invites" },
              { key: "customize", title: "Customize" },
              { key: "achievements", title: "Achievements", desc: "Collect them all" },
            ].map((m) => {
              const disabled = false;
              return (
                <button
                  key={m.key}
                  onClick={() => startModeFlow(m.key)}
                  className={`text-left rounded-3xl p-8 border transition ${
                    "bg-white border-gray-100 hover:scale-[0.99] active:scale-95"
                  }`}
                  style={{ boxShadow: disabled ? "none" : "0 10px 30px rgba(0,0,0,0.06)" }}
                >
                  <div className="text-2xl font-light text-gray-900">{m.title}</div>
                  {m.key === "login" && <div className="text-sm font-light text-gray-500 mt-2">{m.desc}</div>}
                </button>
              );
            })}
          </div>

          <div className="mt-10 text-sm text-gray-500 font-light"></div>
        </div>
      </Layout>
    );
  }

  if (mode === "login" && menuStep === "login") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-10 text-center max-w-3xl w-full border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-5xl font-light text-gray-900 mb-4">Login</h1>
          {user ? (
            <div className="space-y-5">
              <p className="text-lg font-light text-gray-600">Signed in as <strong>{user.username}</strong></p>
              <div className="flex justify-center gap-3 flex-wrap">
                <button onClick={() => startModeFlow("online")} className="bg-green-600 text-white rounded-2xl px-6 py-3">Play Online</button>
                <button onClick={() => { playSfx("menu_back"); localStorage.removeItem('rgb_token'); setToken(null); setUser(null); setAchievements([]); setUserRank(null); }} className="bg-red-600 text-white rounded-2xl px-6 py-3">Logout</button>
                <button onClick={() => { playSfx("menu_select"); setPasswordResetOpen((open) => !open); }} className="bg-gray-900 text-white rounded-2xl px-6 py-3">Password Reset</button>
                <button onClick={goHome} className="bg-gray-200 text-gray-900 rounded-2xl px-6 py-3">Return Home</button>
              </div>
              {passwordResetOpen && <PasswordResetPanel />}
            </div>
          ) : (
            <div className="space-y-6">
              <Login onLogin={(u, t) => { setUser(u); setToken(t); }} />
              <button onClick={goHome} className="bg-gray-200 text-gray-900 rounded-2xl px-6 py-3">Return Home</button>
            </div>
          )}
        </div>
      </Layout>
    );
  }

  if ((mode === "online" || mode === "online2v2") && menuStep !== "playing") {
    return (
      <Layout>
        <CharSelectModal />
        <div className="bg-white rounded-3xl p-8 text-center max-w-4xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-5xl font-light text-gray-900 mb-4">{mode === "online2v2" ? "Online 2v2" : "Online 1v1"}</h1>

          {!user ? (
            <div className="space-y-6">
              <p className="text-lg font-light text-gray-500">Log in from the home screen to play online.</p>
              <div className="pt-4">
                <button onClick={() => startModeFlow("login")} className="bg-gray-900 text-white rounded-2xl px-6 py-3 hover:opacity-90 transition mr-3">Go to Login</button>
                <button onClick={goHome} className="bg-gray-200 text-gray-900 rounded-2xl px-6 py-3 hover:opacity-90 transition">Return Home</button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-col items-center gap-3">
                <p className="text-lg font-light text-gray-500">Logged in as <strong>{user.username}</strong></p>
                <table className="text-sm border border-gray-200 rounded-2xl overflow-hidden">
                  <tbody>
                    <tr className="bg-gray-50">
                      <th className="px-4 py-2 font-medium text-gray-600 border-r border-gray-200">Record</th>
                      <td className="px-4 py-2 text-gray-900">{currentRecord}</td>
                      <th className="px-4 py-2 font-medium text-gray-600 border-x border-gray-200">WLR</th>
                      <td className="px-4 py-2 text-gray-900">{currentWlr}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="flex flex-col items-center gap-4">
                {matched && (
                  <div className="p-4 border rounded-md w-full max-w-md">
                    <div className="text-sm text-gray-600 mb-2">Match Found</div>
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-medium">You ({user.username})</div>
                        <div className="text-xs">Record: {currentRecord}</div>
                        <div className="text-xs">Side: {matched.side === 'left' ? 'Left' : 'Right'}</div>
                      </div>
                      <div>
                        <div className="font-medium">Opponent: {matched.opponent?.username}</div>
                        <div className="text-xs">Record: {matched.opponent?.wins ?? 0}W - {matched.opponent?.losses ?? 0}L</div>
                      </div>
                    </div>
                  </div>
                )}
                {!(queueing || charSelect || matched || onlineMatchRef.current?.matchId) ? (
                <button
                  onClick={() => {
                    setOnlineError("");
                    if (socketRef.current) socketRef.current.disconnect();
                    const privateInvite = pendingPrivateInviteRef.current;
                    const teamInvite = pendingTeamInviteRef.current;
                    if (mode === "online2v2" && !teamInvite?.inviteId) {
                      setOnlineError("Invite a friend from Friends List first, then accept/join the 2v2 request.");
                      return;
                    }
                    const sockToken = token || (typeof localStorage !== 'undefined' ? localStorage.getItem('rgb_token') : null);
                    const s = createSocket(sockToken);
                    try {
                      s.on('connect_error', (err) => {
                        console.error('[SOCKET] connect_error', err);
                        setQueueing(false);
                        setOnlineError("Could not connect to matchmaking. Restart npm run dev and try again.");
                      });
                    } catch { /* Optional UI update. */ }
                    socketRef.current = s;
                    setQueueing(true);

                    s.on('connect', () => {
                      setOnlineError("");
                      if (teamInvite?.inviteId) {
                        s.emit('team:join', { inviteId: teamInvite.inviteId });
                      } else if (privateInvite?.inviteId) {
                        s.emit('private:join', { inviteId: privateInvite.inviteId });
                      } else {
                        s.emit('queue:join', { side: 'left' });
                      }
                    });

                    s.on('private:waiting', () => {
                      setQueueing(true);
                      setOnlineError("Waiting for your friend to join the private match...");
                    });

                    s.on('match:error', (payload) => {
                      setQueueing(false);
                      setOnlineError(payload?.error || "Matchmaking error.");
                    });

                    s.on('team:waiting', () => {
                      setQueueing(true);
                      setOnlineError("Waiting for your friend to join the 2v2 team...");
                    });

                    s.on('team:queued', () => {
                      setQueueing(true);
                      setOnlineError("Team ready. Searching for opponents... bot team starts after 15 seconds if nobody is found.");
                    });

                    s.on('queue:matched', (d) => {
                      setMatched(d);
                      setQueueing(false);
                      setOnlineError("");
                    });

                    s.on('char:selectStart', (d) => {
                      const lockedSecretColor = getLockedSecretColor(user?.username);
                      const nextMatchId = d.matchId || (matched && matched.matchId) || (d && d.matchId);
                      if (d?.matchId) {
                        setMatched((prev) => {
                          if (prev && prev.matchId === d.matchId) return prev;
                          return { ...(prev || {}), matchId: d.matchId, side: d.side || prev?.side, slot: d.slot || prev?.slot, mode: d.mode || prev?.mode };
                        });
                      }
                      setCharSelect({
                        timeLeft: d.timeLimit || 20000,
                        matchId: nextMatchId,
                        me: lockedSecretColor,
                        opponent: null,
                        map: null,
                        opponentMap: false,
                        lockedSecretColor,
                      });
                      if (lockedSecretColor && nextMatchId) {
                        try {
                          const slot = matched?.slot || onlineMatchRef.current?.slot;
                          const side = matched?.side || onlineMatchRef.current?.side || "left";
                          if (slot === "p2") setP2Color(lockedSecretColor);
                          else if (side === "left") setP1Color(lockedSecretColor);
                          else setP2Color(lockedSecretColor);
                        } catch { /* Continue if browser storage or media is unavailable. */ }
                        s.emit('char:selected', { matchId: nextMatchId, character: lockedSecretColor });
                      }
                    });

                    s.on('opponent:charSelected', (payload) => {
                      const c = payload?.character;
                      setCharSelect((prev) => {
                        if (!prev) return prev;
                        return { ...prev, opponent: c || prev.opponent };
                      });

                      if (payload?.slot === "p1") setP1Color((prev) => c || prev);
                      else if (payload?.slot === "p2") setP2Color((prev) => c || prev);
                      else {
                        const side = payload?.side || matched?.side || (onlineMatchRef.current && onlineMatchRef.current.side) || 'right';
                        if (side === 'left') {
                          setP2Color((prev) => c || prev);
                        } else {
                          setP1Color((prev) => c || prev);
                        }
                      }
                    });

                    s.on('opponent:mapSelected', () => {
                      setCharSelect((prev) => prev ? { ...prev, opponentMap: true } : prev);
                    });

    s.on('char:forfeit', () => {
      refreshOnlineUser();
      clearOnlineSession({ disconnectSocket: true, keepLobby: false });
      setMode("home");
      setMenuStep("idle");
      resetAll();
    });

                      s.on('opponent:disconnected', (d) => {
                        const grace = (d && d.grace) || 10000;
                        setOpponentDisconnected(true);
                        setForfeitRemaining(grace);
                        if (forfeitIntervalRef.current) clearInterval(forfeitIntervalRef.current);
                        forfeitIntervalRef.current = setInterval(() => {
                          setForfeitRemaining((prev) => {
                            const next = Math.max(0, prev - 250);
                            if (next <= 0) {
                              clearInterval(forfeitIntervalRef.current);
                              forfeitIntervalRef.current = null;
                              if (socketRef.current) { socketRef.current.disconnect(); socketRef.current = null; }
                              onlineMatchRef.current = null;
                              setMatched(null);
                              setQueueing(false);
                              setMenuStep('idle');
                            }
                            return next;
                          });
                        }, 250);
                      });
                    
    s.on('opponent:reconnected', () => {
      if (forfeitIntervalRef.current) {
        clearInterval(forfeitIntervalRef.current);
        forfeitIntervalRef.current = null;
      }
      setOpponentDisconnected(false);
      setForfeitRemaining(0);
    });

                    s.on('match:start', (d) => {
                      pendingPrivateInviteRef.current = null;
                      pendingTeamInviteRef.current = null;
                      resetAll();
                      if (d?.matchId) {
                        setMatched((prev) => (prev && prev.matchId === d.matchId ? prev : { ...(prev || {}), matchId: d.matchId, side: d.side }));
                      }
                      remoteRef.current = null;
                      onlineMatchRef.current = {
                        matchId: d.matchId || (matched && matched.matchId),
                        side: d.side,
                        bot: !!d.bot,
                        botDifficulty: d.botDifficulty || null,
                        p1UserId: d.p1UserId,
                        p2UserId: d.p2UserId,
                        p1Username: d.p1Username,
                        p2Username: d.p2Username,
                        mode: d.mode || mode,
                        slot: d.slot,
                        p1Char: d.p1Char,
                        p2Char: d.p2Char,
                        e1Char: d.e1Char,
                        e2Char: d.e2Char,
                        e1Username: d.e1Username,
                        e2Username: d.e2Username,
                      };
                      onlineReturnScheduledRef.current = false;
                      setOnlinePlayerNames({
                        p1: d.p1Username || "Player 1",
                        p2: d.p2Username || "Player 2",
                      });
                      setP1Color(d.p1Char || p1Color);
                      setP2Color(d.p2Char || p2Color);
                      if (d.e1Char) setOpp1Color(d.e1Char);
                      if (d.e2Char) setOpp2Color(d.e2Char);
                      setStage(d.stage || "default");
                      setCharSelect(null);
                      setMode(d.mode === "online2v2" ? "online2v2" : "online");
                      setPins([]);
                      setMenuStep('playing');
                      setTimeout(() => {
                        const fullscreenTarget = document.documentElement;
                        if (fullscreenTarget && !document.fullscreenElement && fullscreenTarget.requestFullscreen) {
                          fullscreenTarget.requestFullscreen().catch(() => {});
                        }
                      }, 0);

                    });

    s.on('state:sync', ({matchId, state}) => {
      if (onlineMatchRef.current?.matchId !== matchId || !state || state.tick <= (remoteRef.current?.tick ?? -1)) return;
      remoteRef.current = state;
      state.sounds.forEach(playSfx);
    });

    s.on('match:result', (d) => {
      setUser((prev) => prev && d ? {
        ...prev,
        elo: typeof d.newElo !== "undefined" ? d.newElo : prev.elo,
        wins: typeof d.wins !== "undefined" ? d.wins : prev.wins,
        losses: typeof d.losses !== "undefined" ? d.losses : prev.losses,
      } : prev);
      const finish = () => {
        refreshOnlineUser();
        refreshAchievements();
        clearOnlineSession({ disconnectSocket: true, keepLobby: false });
        setSettingsOpen(false);
        setMode("home");
        setMenuStep("idle");
        resetAll();
      };
      if (onlineReturnScheduledRef.current) return;
      if (menuStepRef.current === "playing") {
        onlineReturnScheduledRef.current = true;
        setManagedTimeout(finish, 2000);
      } else {
        finish();
      }
    });

    s.on('match:ended', () => {
      refreshOnlineUser();
      clearOnlineSession({ disconnectSocket: true, keepLobby: false });
      setSettingsOpen(false);
      setMode("home");
      setMenuStep("idle");
      resetAll();
    });

                  }}
                  className="bg-green-600 text-white rounded-2xl px-6 py-3 hover:opacity-90 transition"
                >
                  {mode === "online2v2" ? "Join Team Queue" : pendingPrivateInviteRef.current ? "Join Private Match" : "Search For Opponent"}
                </button>
                ) : (
                  <button onClick={() => {
                    if (socketRef.current) {
                      socketRef.current.emit('queue:cancel');
                      socketRef.current.disconnect();
                      socketRef.current = null;
                    }
                    setQueueing(false);
                    setMatched(null);
                    setOnlineError("");
                  }} className="bg-yellow-600 text-white rounded-2xl px-6 py-3 hover:opacity-90 transition">Cancel Search</button>
                )}
                {onlineError && <div className="text-red-500 text-sm max-w-md">{onlineError}</div>}
                <button onClick={() => { goHome(); localStorage.removeItem('rgb_token'); setToken(null); setUser(null); setAchievements([]); }} className="bg-red-600 text-white rounded-2xl px-6 py-3">Logout</button>
                <button onClick={() => setMenuStep('leaderboard')} className="bg-gray-900 text-white rounded-2xl px-6 py-3">Leaderboard</button>
                <button onClick={goHome} className="bg-gray-200 text-gray-900 rounded-2xl px-6 py-3">Return Home</button>
              </div>

              {menuStep === 'leaderboard' && <div className="mt-6"><Leaderboard /></div>}
            </div>
          )}

        </div>
      </Layout>
    );
  }

  if (menuStep === "p1") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-16 text-center max-w-6xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-6xl font-light text-gray-900 mb-4">Choose Player 1</h1>
          <p className="text-xl font-light text-gray-500 mb-10">
            {mode === "practice"
              ? "Practice — Pick your fighter"
              : mode === "single"
              ? "Single Player — Pick your fighter"
              : mode === "offline"
              ? "Offline 1v1 — Pick P1 fighter"
              : mode === "coop"
              ? "2v2 — Pick P1 fighter"
              : "Ladder — Pick your fighter"}
          </p>

          <div className={playerColors.length===1 ? "flex justify-center" : "grid grid-cols-4 gap-6"}>
            {playerColors.map((c) => {
              const locked = !canUseColor(c);
              return (
              <ColorCard
                key={c}
                color={c}
                selected={p1Color === c}
                onClick={() => {
                  if (locked) return;
                  playSfx("menu_select");
                  setP1Color(c);

                  if (mode === "ladder") {
                    setLadderOppOrder(shuffle(LADDER_POOL_COLORS).slice(0, 8));
                  }

                  setManagedTimeout(() => proceedAfterP1(), 0);
                }}
                locked={locked}
                lockText={lockTextForColor(c)}
              />
            );
            })}
          </div>

          <button onClick={goHome} className="mt-10 text-sm text-gray-400 hover:text-gray-600 font-light transition-colors">
            {"\u2190"} Back to Home
          </button>
        </div>
      </Layout>
    );
  }

  if (menuStep === "opp1") {
    const title = mode === "practice" ? "Choose Dummy Color" : mode === "coop" ? "Choose Opponent 1" : "Choose Opponent";
    const subtitle =
      mode === "practice" ? "Dummy doesn’t fight back. 100 HP, (use Refresh to bring it back)." : "Pick AI Fighter";

    return (
      <Layout>
        <div className="bg-white rounded-3xl p-16 text-center max-w-6xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-6xl font-light text-gray-900 mb-4">{title}</h1>
          <p className="text-xl font-light text-gray-500 mb-10">{subtitle}</p>

          <div className="grid grid-cols-4 gap-6">
            {selectionColors(user?.username, false).map((c) => {
              const locked = !canUseColor(c);
              return (
              <ColorCard
                key={c}
                color={c}
                selected={opp1Color === c}
                onClick={() => {
                  if (locked) return;
                  playSfx("menu_select");
                  setOpp1Color(c);
                  setManagedTimeout(() => proceedAfterOpp1(), 0);
                }}
                locked={locked}
                lockText={lockTextForColor(c)}
              />
            );
            })}
          </div>

          <button
            onClick={() => {
              playSfx("menu_back");
              setOpp1Color(null);
              if (mode === "coop") setMenuStep("p2");
              else setMenuStep("p1");
            }}
            className="mt-10 text-sm text-gray-400 hover:text-gray-600 font-light transition-colors"
          >
            {"\u2190"} Back
          </button>
        </div>
      </Layout>
    );
  }

  if (menuStep === "opp2") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-16 text-center max-w-6xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-6xl font-light text-gray-900 mb-4">Choose Opponent 2</h1>
          <p className="text-xl font-light text-gray-500 mb-10">Pick the AI Fighter 2</p>

          <div className="grid grid-cols-4 gap-6">
            {selectionColors(user?.username, false).map((c) => {
              const locked = !canUseColor(c);
              return (
              <ColorCard
                key={c}
                color={c}
                selected={opp2Color === c}
                onClick={() => {
                  if (locked) return;
                  playSfx("menu_select");
                  setOpp2Color(c);
                  setManagedTimeout(() => proceedAfterOpp2(), 0);
                }}
                locked={locked}
                lockText={lockTextForColor(c)}
              />
            );
            })}
          </div>

          <button
            onClick={() => {
              playSfx("menu_back");
              setOpp2Color(null);
              setMenuStep("opp1");
            }}
            className="mt-10 text-sm text-gray-400 hover:text-gray-600 font-light transition-colors"
          >
            {"\u2190"} Back
          </button>
        </div>
      </Layout>
    );
  }

  if (menuStep === "p2") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-16 text-center max-w-6xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-6xl font-light text-gray-900 mb-4">Choose Player 2</h1>
          <p className="text-xl font-light text-gray-500 mb-10">{mode === "offline" ? "Offline 1v1 — Pick P2 Fighter" : "2v2 — Pick P2 Fighter"}</p>

          <div className="grid grid-cols-4 gap-6">
            {selectionColors(user?.username, false).map((c) => {
              const locked = !canUseColor(c);
              return (
              <ColorCard
                key={c}
                color={c}
                selected={p2Color === c}
                onClick={() => {
                  if (locked) return;
                  playSfx("menu_select");
                  setP2Color(c);
                  setManagedTimeout(() => proceedAfterP2(), 0);
                }}
                locked={locked}
                lockText={lockTextForColor(c)}
              />
            );
            })}
          </div>

          <button
            onClick={() => {
              playSfx("menu_back");
              setP2Color(null);
              setMenuStep("p1");
            }}
            className="mt-10 text-sm text-gray-400 hover:text-gray-600 font-light transition-colors"
          >
            {"\u2190"} Back
          </button>
        </div>
      </Layout>
    );
  }

  if (menuStep === "difficulty") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-16 text-center max-w-3xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-5xl font-light text-gray-900 mb-4">Select Difficulty</h1>
          <p className="text-lg font-light text-gray-500 mb-12">{mode === "ladder" ? "Choose your difficulty level." : ""}</p>

          <div className="space-y-4">
            {[
              { name: "easy", desc: "" },
              { name: "medium", desc: "" },
              { name: "hard", desc: "" },
            ].map(({ name, desc }) => (
              <button
                key={name}
                onClick={() => {
                  playSfx("menu_select");
                  setDifficulty(name);
                  setManagedTimeout(() => proceedAfterDifficulty(), 0);
                }}
                className="w-full py-8 bg-white border border-gray-100 rounded-2xl hover:scale-[0.98] active:scale-95 transition-all duration-150"
                style={{ boxShadow: "0 10px 30px rgba(0, 0, 0, 0.05)" }}
              >
                <h2 className="text-3xl font-light mb-2 capitalize">{name}</h2>
                <p className="text-sm text-gray-500 font-light">{desc}</p>
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              playSfx("menu_back");
              setDifficulty(null);
              if (mode === "single") setMenuStep("opp1");
              else if (mode === "coop") setMenuStep("opp2");
              else if (mode === "ladder") setMenuStep("p1");
            }}
            className="mt-8 text-sm text-gray-400 hover:text-gray-600 font-light transition-colors"
          >
            {"\u2190"} Back
          </button>
        </div>
      </Layout>
    );
  }

  if (menuStep === "stage") {
    const stageChoices = [
      { key: "default", title: "Default Stage", desc: "Classic arena with platforms" },
      { key: "recursion", title: "Recursion", desc: "Pyramid platforms" },
      { key: "sky", title: "Fly High City", desc: "Asymmetric floating platforms" },
      { key: "hourglass", title: "Hourglass", desc: "Narrow center bridge with high ledges" },
      { key: "bottom", title: "Bottom Feeder", desc: "Abyssal staggered platforms" },
    ];

    return (
      <Layout>
        <div className="bg-white rounded-3xl p-10 text-center max-w-7xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-5xl font-light text-gray-900 mb-4">Select Stage</h1>
          <p className="text-lg font-light text-gray-500 mb-12 mt-12">Choose your battlefield.</p>

          <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-6">
            {stageChoices.map((s) => (
              <button
                key={s.key}
                onClick={() => {
                  playSfx("menu_select");
  setStage(s.key);

  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  }

  setManagedTimeout(() => proceedAfterStage(), 0);
}}
                className="p-10 bg-white border border-gray-100 rounded-2xl hover:scale-[0.98] active:scale-95 transition-all duration-150"
                style={{ boxShadow: "0 10px 30px rgba(0, 0, 0, 0.05)" }}
              >
                <div
                  className={`mb-6 h-40 rounded-2xl flex items-center justify-center ${
                    s.key === "recursion"
                      ? "bg-gradient-to-b from-gray-700 to-gray-900"
                      : s.key === "sky"
                      ? "bg-gradient-to-b from-sky-100 to-blue-200"
                      : s.key === "hourglass"
                      ? "bg-gradient-to-b from-amber-100 to-purple-200"
                      : s.key === "bottom"
                      ? "bg-gradient-to-b from-cyan-950 to-blue-700"
                      : "bg-gradient-to-b from-gray-100 to-gray-200"
                  }`}
                >
                  <div className="text-6xl">
                    {s.key === "recursion" ? "🔺" : s.key === "sky" ? "☁️" : s.key === "hourglass" ? "⌛" : s.key === "bottom" ? "🌊" : "🏛️"}
                  </div>
                </div>
                <h2 className="text-2xl font-light text-gray-900 mb-2">{s.title}</h2>
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              playSfx("menu_back");
              setStage(null);
              if (mode === "practice") setMenuStep("opp1");
              else if (mode === "single") setMenuStep("difficulty");
              else if (mode === "offline") setMenuStep("p2");
              else if (mode === "coop") setMenuStep("difficulty");
            }}
            className="mt-8 text-sm text-gray-400 hover:text-gray-600 font-light transition-colors"
          >
            {"\u2190"} Back
          </button>
        </div>
      </Layout>
    );
  }

  if (menuStep === "playing") {
    const ladderLabel = mode === "ladder" ? `Ladder Match ${ladderIndex + 1} / ${LADDER_TOTAL_MATCHES}` : null;

    const onExit = () => {
      if (mode === "ladder") {
        setLadderExitConfirmOpen(true);
        return;
      }
      goHome();
    };

    const confirmLadderExit = () => {
      setLadderExitConfirmOpen(false);
      goHome();
    };

    const onNextMatchLadder = () => {
      if (!matchWinnerText) return;

      if (matchWinnerText === "Team 1") {
        const next = ladderIndex + 1;

        setLadderIndex(next);
        setStage(randStage());
        setGameOver(false);
        setRoundWinnerText(null);
        setMatchWinnerText(null);
        keysPressed.current = {};
        primeNewRound();
        setMenuStep("playing");
      } else {
        setLadderLoss(false);
        setGameOver(false);
        setRoundWinnerText(null);
        setMatchWinnerText(null);
        keysPressed.current = {};
        primeNewRound();
        setMenuStep("playing");
      }
    };

    const winnerDisplayName = matchWinnerText === "Team 1"
      ? mode === "online" ? onlinePlayerNames.p1 || "Player 1" : "Team 1"
      : matchWinnerText === "Team 2"
      ? mode === "online" ? onlinePlayerNames.p2 || "Player 2" : "Team 2"
      : "";
    const showOverlay = gameOver;
    const pinMatch=onlineMatchRef.current;
    const hudPins=visiblePins(pins,pinMatch);

    return (
      <div className="fixed inset-0 overflow-hidden" style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "Helvetica Neue", Arial, sans-serif' }}>
        <canvas ref={canvasRef} className="absolute inset-0" />

        {!fatalScene && <GlobalSettingsButton />}
        {!fatalScene && !gameOver && [1,2].map(team=>hudPins.some(pin=>pin.team===team) && <aside key={team} aria-label={`Team ${team} pinned moves`}
          className="absolute pointer-events-none text-white space-y-1" style={{
            // The arena is 900 x 500, centered and scaled to fit the viewport.
            [team===1?"left":"right"]:"calc(50% - min(21.55vw, 38.79vh))",
            top:training.frames && mode==="practice" ? "calc(50% - min(19vw, 34.2vh))" : "calc(50% - min(26.22vw, 47.2vh))",
            width:mode==="practice" ? "min(32vw, 57.6vh)" : "min(16.5vw, 29.7vh)",
            fontSize:"clamp(10px, min(1.27vw, 2.29vh), 26px)",lineHeight:1.16
          }}>
          {hudPins.filter(pin=>pin.team===team).sort((a,b)=>a.slot.localeCompare(b.slot)).map(({id,slot,color,name,command})=>{
            const index=!pinMatch && slot==="p2"?1:0;
            const pad=index===0 && pinDevice!=="keyboard";
            const binds=index===1?p2Binds:pad?p1ControllerBinds:p1Binds;
            return <div key={id} style={{marginLeft:team===2?"auto":0, textAlign:team===2?"right":"left"}} className="bg-slate-950/90 rounded-md px-2 py-1 w-fit max-w-full">
              <b className="capitalize">{mode==="coop" && "P"+(index+1)+" "}{color} &middot; {name}</b>
              <div className="text-sky-200 font-medium">{commandText(command,binds,pad?pinDevice:"keyboard")}</div>
            </div>
          })}
        </aside>)}
        {MovesModal()}
        <SettingsModal />

        {ladderExitConfirmOpen && mode === "ladder" && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/35">
            <div className="bg-white/95 backdrop-blur rounded-3xl p-8 border border-gray-200 text-center max-w-md mx-6">
              <div className="text-2xl font-light text-gray-900 mb-3">Are you sure you want to return home?</div>
              <div className="text-sm text-gray-600 font-light mb-7">Leaving now resets your ladder run.</div>
              <div className="flex gap-3 justify-center">
                <button onClick={confirmLadderExit} className="rounded-2xl px-6 py-3 bg-red-600 text-white hover:opacity-90 transition">
                  Return Home
                </button>
                <button onClick={() => setLadderExitConfirmOpen(false)} className="rounded-2xl px-6 py-3 border border-gray-200 hover:bg-gray-50 transition font-light text-gray-800">
                  Keep Playing
                </button>
              </div>
            </div>
          </div>
        )}

        {(!fatalScene || inDrill) && <div className="absolute bottom-2 left-6 z-40 flex items-center gap-3">
          <button onClick={onExit} className="bg-white/80 backdrop-blur border border-gray-200 rounded-xl px-5 py-2 hover:bg-white transition">
            <span className="text-sm text-gray-800 font-light">Exit</span>
          </button>

          {mode === "practice" && (
            <button
              onClick={() => {
                if (practiceRefreshRef.current) practiceRefreshRef.current();
              }}
              className="bg-white/80 backdrop-blur border border-gray-200 rounded-xl px-5 py-2 hover:bg-white transition"
            >
              <span className="text-sm text-gray-800 font-light">Refresh</span>
            </button>
          )}
          

          {ladderLabel && <div className="bg-white/80 backdrop-blur border border-gray-200 rounded-xl px-4 py-2 text-sm font-light text-gray-800">{ladderLabel}</div>}
          {mode === "practice" && <button
            className="bg-gray-950 text-white border border-gray-600 rounded-xl px-4 py-2 text-sm font-bold"
            onClick={() => practiceRefreshRef.current?.(!inDrill)}>
            {inDrill ? "End Fatal Error Practice" : "Fatal Error Practice"}
          </button>}
        </div>}

        {showOverlay && (
          <div className={fatalScene ? "absolute inset-x-0 bottom-3 flex justify-center" : "absolute inset-0 flex items-center justify-center"}>
            <div className={fatalScene ? "bg-white/95 rounded-2xl p-2" : "bg-white/85 backdrop-blur rounded-3xl p-10 border border-gray-200 text-center max-w-xl mx-6"}>
              {!fatalScene && <>
              <div className="text-3xl font-light text-gray-900 mb-2">{matchWinnerText ? `${winnerDisplayName} won the game` : `${roundWinnerText || "Round complete"}`}</div>
              <div className="text-sm text-gray-600 font-light mb-6">{matchWinnerText ? "Best of 3 complete." : "Next round starting..."}</div>

              </>}
              <div className="flex gap-3 justify-center flex-wrap">
                {(mode === "online" || mode === "online2v2") && matchWinnerText ? (
                  <div className="bg-gray-900 text-white rounded-2xl px-6 py-3">
                    Returning to lobby...
                  </div>
                ) : !matchWinnerText ? (
                  <div className="bg-gray-900 text-white rounded-2xl px-6 py-3">
  Next round starting...
</div>
                ) : mode === "ladder" ? (
                  <button onClick={onNextMatchLadder} className="bg-gray-900 text-white rounded-2xl px-6 py-3 hover:opacity-90 transition">
                    {matchWinnerText === "Team 1" ? "Next Ladder Match" : "Try Again"}
                  </button>
                ) : (
                  <button onClick={() => startModeFlow(mode)} className="bg-gray-900 text-white rounded-2xl px-6 py-3 hover:opacity-90 transition">
                    Back to Mode Menu
                  </button>
                )}

                {mode !== "online" && mode !== "online2v2" && (
                  <button onClick={onExit} className="rounded-2xl px-6 py-3 border border-gray-200 hover:bg-gray-50 transition font-light text-gray-800">
                    Home
                  </button>
                )}
              </div>
                
              {mode === "practice" && <div className="mt-4 text-xs text-gray-500 font-light">Tip: Use Refresh to reset positions and bring the dummy back after a KO.</div>}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (menuStep === "ladder_result") {
    return (
      <Layout>
        <div className="bg-white rounded-3xl p-16 text-center max-w-3xl border border-black/5" style={{ boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.06)" }}>
          <h1 className="text-5xl font-light text-gray-900 mb-4">Ladder</h1>

          {ladderWin ? (
            <>
              <p className="text-lg font-light text-gray-600">You are the Ultimate RGB Fighter!</p>
              <LadderChampion outfit={outfits[offlineColor]} color={offlineColor} />
              <div className="flex flex-wrap gap-3 justify-center">
              <button onClick={goHome} className="rounded-2xl px-6 py-3 border border-gray-300 hover:bg-gray-50">Return to Home</button>
              <button
                onClick={() => {
                  setLadderWin(false);
                  setLadderIndex(0);
                  startModeFlow("ladder");
                }}
                className="bg-gray-900 text-white rounded-2xl px-6 py-3 hover:opacity-90 transition"
              >
                Run Ladder Again
              </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-lg font-light text-gray-600 mb-10">You lost!</p>
              <div className="flex gap-3 justify-center">
                <button
                  onClick={() => {
                    setLadderLoss(false);
                    setGameOver(false);
                    setRoundWinnerText(null);
                    setMatchWinnerText(null);
                    keysPressed.current = {};
                    primeNewRound();
                    setMenuStep("playing");
                  }}
                  className="bg-gray-900 text-white rounded-2xl px-6 py-3 hover:opacity-90 transition"
                >
                  Try Again
                </button>
                <button onClick={goHome} className="rounded-2xl px-6 py-3 border border-gray-200 hover:bg-gray-50 transition font-light text-gray-800">
                  Home
                </button>
              </div>
            </>
          )}
        </div>
      </Layout>
    );
  }

  return null;
}

export default FighterGame;
