package app;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import com.maxmind.geoip2.DatabaseReader;
import jakarta.annotation.PostConstruct;
import org.springframework.web.util.UriComponentsBuilder;
import java.io.File;
import java.net.InetAddress;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

@SpringBootApplication
@EnableScheduling
public class App {
    public static void main(String[] a) { SpringApplication.run(App.class, a); }
}

@Configuration
@EnableWebSocket
class WsConfig implements WebSocketConfigurer {
    private final ChatHandler h; private final String[] origins;
    WsConfig(ChatHandler h, @Value("${app.allowedOrigins}") String[] o) { this.h = h; this.origins = o; }
    public void registerWebSocketHandlers(WebSocketHandlerRegistry r) {
        r.addHandler(h, "/ws").setAllowedOriginPatterns(origins);
    }
}

/** All state lives in memory only. Nothing is stored or logged. */
@Component
class ChatHandler extends TextWebSocketHandler {
    static class User { WebSocketSession s; String ip, cc; Room room; String pid; int slot;
        Deque<Long> times = new ArrayDeque<>(); String last = ""; int repeat; }
    static class Msg { String id, pid, cc, text; int slot; Map<String, String> rx = new LinkedHashMap<>(); }
    static class Room { List<User> m = new ArrayList<>(); int max; boolean group;
        Map<String, Msg> msgs = new LinkedHashMap<>() { @Override protected boolean removeEldestEntry(Map.Entry<String, Msg> e) { return size() > 200; } }; }

    @Value("${app.maxLen}") int maxLen;
    @Value("${app.rateCount}") int rateCount;
    @Value("${app.rateSeconds}") int rateSeconds;
    @Value("${app.maxPerIp}") int maxPerIp;
    @Value("${app.groupSize}") int groupSize;
    @Value("${app.trustProxy}") boolean trustProxy;
    @Value("${app.countryHeader}") String countryHeader;
    @Value("${app.geoipDb}") String geoipDb;
    @Value("${app.allowDevCountry}") boolean allowDev;
    private DatabaseReader geo;
    @PostConstruct void initGeo() {
        try { if (!geoipDb.isBlank() && new File(geoipDb).exists()) geo = new DatabaseReader.Builder(new File(geoipDb)).build(); }
        catch (Exception ignored) { }
    }

    private static final Pattern LINK = Pattern.compile(
        "(https?://|www\\.)\\S+|\\b[\\w-]+\\.(com|net|org|io|dev|in|me|ly|co|xyz)\\b", Pattern.CASE_INSENSITIVE);
    private final ObjectMapper om = new ObjectMapper();
    private final Map<String, User> users = new ConcurrentHashMap<>();
    private final Map<String, Integer> perIp = new ConcurrentHashMap<>();
    private final Deque<User> duoQueue = new ArrayDeque<>();
    private final List<Room> groups = new ArrayList<>();
    private final Object lock = new Object();

    @Override public void afterConnectionEstablished(WebSocketSession s) throws Exception {
        String ip = clientIp(s);
        if (perIp.merge(ip, 1, Integer::sum) > maxPerIp) {
            perIp.merge(ip, -1, Integer::sum);
            s.close(CloseStatus.POLICY_VIOLATION); return;
        }
        User u = new User(); u.s = s; u.ip = ip; u.cc = country(s, ip); u.pid = UUID.randomUUID().toString().substring(0, 8); users.put(s.getId(), u);
        send(u, Map.of("t", "online", "n", users.size()));
    }

    @Override public void afterConnectionClosed(WebSocketSession s, CloseStatus st) {
        User u = users.remove(s.getId()); if (u == null) return;
        synchronized (lock) { leave(u); }
        perIp.computeIfPresent(u.ip, (k, v) -> v <= 1 ? null : v - 1);
    }

    @Override protected void handleTextMessage(WebSocketSession s, TextMessage tm) throws Exception {
        User u = users.get(s.getId()); if (u == null) return;
        JsonNode j; try { j = om.readTree(tm.getPayload()); } catch (Exception e) { return; }
        String t = j.path("t").asText("");
        synchronized (lock) {
            switch (t) {
                case "find" -> { leave(u); if ("group".equals(j.path("mode").asText())) joinGroup(u); else joinDuo(u); }
                case "leave", "cancel" -> leave(u);
                case "typing" -> { if (u.room != null) others(u, m("t", "typing", "pid", u.pid, "cc", u.cc)); }
                case "msg" -> chat(u, j.path("text").asText(""), j.hasNonNull("replyTo") ? j.get("replyTo").asText() : null);
                case "react" -> react(u, j.path("id").asText(""), j.path("emoji").asText(""));
            }
        }
    }

    private void chat(User u, String raw, String replyId) {
        if (u.room == null) return;
        String text = raw.trim(); if (text.isEmpty()) return;
        if (text.length() > maxLen) { err(u, "Messages can be up to " + maxLen + " characters."); return; }
        if (LINK.matcher(text).find()) { err(u, "Links aren’t allowed."); return; }
        long now = System.currentTimeMillis();
        while (!u.times.isEmpty() && now - u.times.peekFirst() > rateSeconds * 1000L) u.times.pollFirst();
        if (u.times.size() >= rateCount) { err(u, "You’re sending too fast. Slow down."); return; }
        u.repeat = text.equals(u.last) ? u.repeat + 1 : 1; u.last = text;
        if (u.repeat > 3) { err(u, "Please don’t repeat the same message."); return; }
        u.times.addLast(now);
        Room r = u.room; Msg g = new Msg();
        g.id = UUID.randomUUID().toString().substring(0, 8); g.pid = u.pid; g.cc = u.cc; g.slot = u.slot; g.text = text;
        Msg q = replyId == null ? null : r.msgs.get(replyId);   // reply target must belong to this room
        r.msgs.put(g.id, g);
        all(r, m("t", "msg", "id", g.id, "pid", u.pid, "slot", u.slot, "cc", u.cc, "text", text,
            "replyTo", q == null ? null : q.id,
            "quote", q == null ? null : m("id", q.id, "cc", q.cc, "text", q.text.length() > 100 ? q.text.substring(0, 100) + "…" : q.text)));
    }

    private void joinDuo(User u) {
        User w; do { w = duoQueue.poll(); } while (w != null && (w == u || !w.s.isOpen()));
        if (w == null) { duoQueue.add(u); send(u, Map.of("t", "searching")); return; }
        Room r = new Room(); r.max = 2; r.m.add(w); r.m.add(u); w.room = r; u.room = r; w.slot = 0; u.slot = 1;
        send(w, m("t", "matched", "mode", "duo", "cc", u.cc, "pid", w.pid, "slot", w.slot)); send(u, m("t", "matched", "mode", "duo", "cc", w.cc, "pid", u.pid, "slot", u.slot));
    }

    private void joinGroup(User u) {
        Room best = null;
        for (Room r : groups) if (r.m.size() < r.max && (best == null || r.m.size() > best.m.size())) best = r;
        if (best == null) { best = new Room(); best.max = groupSize; best.group = true; groups.add(best); }
        u.slot = freeSlot(best); best.m.add(u); u.room = best;
        send(u, m("t", "matched", "mode", "group", "pid", u.pid, "slot", u.slot));
        others(u, m("t", "notice", "ev", "joined", "cc", u.cc));
        count(best);
    }

    private void leave(User u) {
        duoQueue.remove(u);
        Room r = u.room; if (r == null) return;
        r.m.remove(u); u.room = null;
        if (!r.group) {
            for (User o : r.m) { o.room = null; send(o, Map.of("t", "partner_left")); }
            r.m.clear();
        } else if (r.m.isEmpty()) groups.remove(r);
        else { for (User o : r.m) send(o, m("t", "notice", "ev", "left", "cc", u.cc)); count(r); }
    }

    static Map<String, Object> m(Object... kv) {
        Map<String, Object> r = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) if (kv[i + 1] != null) r.put((String) kv[i], kv[i + 1]);
        return r;
    }
    /** Tells every member of the room the current participant count. */
    private void count(Room r) { for (User o : r.m) send(o, m("t", "count", "n", r.m.size(), "max", r.max)); }

    private String clientIp(WebSocketSession s) {
        String x = trustProxy ? s.getHandshakeHeaders().getFirst("X-Forwarded-For") : null;
        if (x != null && !x.isBlank()) return x.split(",")[0].trim();
        return s.getRemoteAddress() == null ? "?" : s.getRemoteAddress().getAddress().getHostAddress();
    }

    /** Country code only; the IP itself is never stored or sent to anyone. */
    private String country(WebSocketSession s, String ip) {
        String cc = null;
        if (allowDev && s.getUri() != null) cc = UriComponentsBuilder.fromUri(s.getUri()).build().getQueryParams().getFirst("cc");
        if (cc == null && trustProxy && !countryHeader.isBlank()) cc = s.getHandshakeHeaders().getFirst(countryHeader);
        if (cc == null && geo != null) {
            try { cc = geo.country(InetAddress.getByName(ip)).getCountry().getIsoCode(); } catch (Exception ignored) { }
        }
        return cc != null && cc.matches("(?i)[a-z]{2}") && !cc.equalsIgnoreCase("XX") ? cc.toUpperCase() : null;
    }

    /** Lowest colour slot (0-3) not used by a current member; freed automatically when someone leaves. */
    private int freeSlot(Room r) {
        for (int i = 0; i < 4; i++) { final int k = i; if (r.m.stream().noneMatch(x -> x.slot == k)) return i; }
        return 0;
    }
    private void all(Room r, Map<String, Object> m) { for (User o : r.m) send(o, m); }

    /** One reaction per person per message: same emoji again removes it, a different emoji replaces it. */
    private void react(User u, String id, String e) {
        if (u.room == null || e.isBlank() || e.length() > 16 || e.chars().anyMatch(Character::isLetterOrDigit)) return;
        Msg g = u.room.msgs.get(id); if (g == null) return;
        if (e.equals(g.rx.get(u.pid))) g.rx.remove(u.pid); else g.rx.put(u.pid, e);
        Map<String, List<String>> sum = new LinkedHashMap<>();
        g.rx.forEach((p, em) -> sum.computeIfAbsent(em, k -> new ArrayList<>()).add(p));
        all(u.room, m("t", "react", "id", g.id, "rx", sum));
    }
    private void others(User u, Map<String, Object> m) { for (User o : u.room.m) if (o != u) send(o, m); }
    private void err(User u, String text) { send(u, Map.of("t", "error", "text", text)); }
    private void send(User u, Map<String, Object> m) {
        try { synchronized (u.s) { if (u.s.isOpen()) u.s.sendMessage(new TextMessage(om.writeValueAsString(m))); } }
        catch (Exception ignored) { }
    }

    @Scheduled(fixedRate = 5000)
    void broadcastOnline() { Map<String, Object> m = Map.of("t", "online", "n", users.size()); users.values().forEach(u -> send(u, m)); }
}
