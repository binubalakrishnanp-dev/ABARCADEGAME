// 1) Replace these two values with your Supabase project's URL and anon/public key.
const SUPABASE_URL = "https://qcjwjjfasfkiqqpdqdfo.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_YmOwYYVKl809PtWaddzlmQ_ZMS_Qlfq";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let authMode = "login";
let currentUser = null;
let currentProfile = null;
const $ = id => document.getElementById(id);
const say = (id, message) => { $(id).textContent = message; };

document.querySelectorAll("[data-auth]").forEach(btn => btn.addEventListener("click", () => {
  authMode = btn.dataset.auth;
  document.querySelectorAll("[data-auth]").forEach(b => b.classList.toggle("active", b === btn));
  $("usernameField").classList.toggle("hidden", authMode !== "signup");
  $("authSubmit").textContent = authMode === "signup" ? "Create my account" : "Enter the arcade";
  $("password").autocomplete = authMode === "signup" ? "new-password" : "current-password";
  say("authMessage", "");
}));

$("authForm").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  say("authMessage", "Please wait...");
  $("authSubmit").disabled = true;
  try {
    if (authMode === "signup") {
      const username = $("username").value.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) throw new Error("Username must be 3–20 characters: letters, numbers or underscores.");
      const { data: existing, error: searchError } = await db.from("profiles").select("id").eq("username", username).maybeSingle();
      if (searchError) throw searchError;
      if (existing) throw new Error("That username is already taken.");
      const { data, error } = await db.auth.signUp({ email, password, options: { data: { username } } });
      if (error) throw error;
      if (!data.session) say("authMessage", "Account created! Check your email to confirm, then log in.");
      else await showApp(data.user);
    } else {
      const { data, error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await showApp(data.user);
    }
  } catch (err) { say("authMessage", err.message || "Something went wrong."); }
  finally { $("authSubmit").disabled = false; }
});

async function showApp(user) {
  currentUser = user;
  const { data: profile, error } = await db.from("profiles").select("*").eq("id", user.id).single();
  if (error) throw error;
  currentProfile = profile;
  $("authView").classList.add("hidden"); $("appView").classList.remove("hidden"); $("userBar").classList.remove("hidden");
  $("navUsername").textContent = "@" + profile.username;
  $("welcomeName").textContent = profile.username.toUpperCase();
  $("profileUsername").textContent = "@" + profile.username;
  updateCoins(profile.coins);
  await loadSocial();
}
function updateCoins(n) { currentProfile.coins = n; $("navCoins").textContent=n; $("mainCoins").textContent=n; $("profileCoins").textContent=n; }
$("logoutBtn").addEventListener("click", async () => { await db.auth.signOut(); location.reload(); });

document.querySelectorAll("[data-page]").forEach(btn => btn.addEventListener("click", () => {
  document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b===btn));
  ["games","friends","profile"].forEach(p=>$(`${p}Page`).classList.toggle("hidden",p!==btn.dataset.page));
}));
$("searchBtn").addEventListener("click", searchPlayers);
$("friendSearch").addEventListener("keydown", e=>{if(e.key==="Enter")searchPlayers();});
async function searchPlayers() {
  const q=$("friendSearch").value.trim().toLowerCase();
  if(q.length<3){$("searchResults").innerHTML='<p class="muted">Enter at least 3 characters.</p>';return;}
  const {data,error}=await db.from("profiles").select("id,username").ilike("username",`%${q}%`).neq("id",currentUser.id).limit(12);
  if(error){$("searchResults").textContent=error.message;return;}
  if(!data.length){$("searchResults").innerHTML='<p class="muted">No players found.</p>';return;}
  const {data:links}=await db.from("friendships").select("requester_id,addressee_id,status");
  $("searchResults").innerHTML="";
  data.forEach(p=>{
    const relation=(links||[]).find(x=>(x.requester_id===p.id&&x.addressee_id===currentUser.id)||(x.requester_id===currentUser.id&&x.addressee_id===p.id));
    let action='<button class="primary" data-add="'+p.id+'">Add friend</button>';
    if(relation) action=`<span class="muted tiny">${relation.status==="accepted"?"Friends":"Request pending"}</span>`;
    $("searchResults").append(personRow(p.username,action));
  });
  document.querySelectorAll("[data-add]").forEach(b=>b.addEventListener("click",()=>sendRequest(b.dataset.add,b)));
}
function personRow(username,action){const d=document.createElement("div");d.className="person";const name=document.createElement("strong");name.textContent="@"+username;const a=document.createElement("div");a.className="person-actions";a.innerHTML=action;d.append(name,a);return d;}
async function sendRequest(id,button){
  button.disabled=true;
  const {error}=await db.from("friendships").insert({requester_id:currentUser.id,addressee_id:id,status:"pending"});
  if(error){alert(error.message);button.disabled=false;}else{button.textContent="Sent";}
}
async function loadSocial(){
  const {data:incoming,error}=await db.from("friendships").select("id,requester_id").eq("addressee_id",currentUser.id).eq("status","pending");
  if(error){console.error(error);return;}
  $("requestCount").textContent=incoming.length;
  $("requestsList").innerHTML="";
  for(const r of incoming){const {data:p}=await db.from("profiles").select("username").eq("id",r.requester_id).single();if(!p)continue;
    const row=personRow(p.username,`<button class="primary" data-accept="${r.id}">Accept</button><button class="ghost" data-decline="${r.id}">Decline</button>`);$("requestsList").append(row);}
  if(!incoming.length)$("requestsList").innerHTML='<p class="muted">No requests yet.</p>';
  document.querySelectorAll("[data-accept]").forEach(b=>b.addEventListener("click",()=>respond(b.dataset.accept,"accepted")));
  document.querySelectorAll("[data-decline]").forEach(b=>b.addEventListener("click",()=>respond(b.dataset.decline,"declined")));
  const {data:accepted}=await db.from("friendships").select("requester_id,addressee_id").eq("status","accepted").or(`requester_id.eq.${currentUser.id},addressee_id.eq.${currentUser.id}`);
  $("friendsList").innerHTML="";
  for(const f of accepted||[]){const id=f.requester_id===currentUser.id?f.addressee_id:f.requester_id;const {data:p}=await db.from("profiles").select("username").eq("id",id).single();if(p)$("friendsList").append(personRow(p.username,"<span class='muted tiny'>Friend</span>"));}
  if(!accepted?.length)$("friendsList").innerHTML='<p class="muted">No friends yet. Search for someone!</p>';
}
async function respond(id,status){const {error}=await db.from("friendships").update({status}).eq("id",id);if(error)alert(error.message);else await loadSocial();}

// Games
document.querySelectorAll("[data-game]").forEach(b=>b.addEventListener("click",()=>launchGame(b.dataset.game)));
$("closeGame").addEventListener("click",()=>$("gameStage").classList.add("hidden"));
function launchGame(game){
  $("gameStage").classList.remove("hidden");$("gameStage").scrollIntoView({behavior:"smooth",block:"start"});
  const content=$("gameContent");content.innerHTML="";
  if(game==="reaction") reactionGame(content);
  if(game==="clicker") clickerGame(content);
  if(game==="ttt") ticTacToe(content);
}
function addText(parent,tag,text){const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;}
async function claimCoins(amount){
  const {data,error}=await db.rpc("claim_arcade_coins",{requested_amount:amount});
  if(error){alert("Coin reward unavailable: "+error.message);return;}
  updateCoins(data);
}
function reactionGame(root){
  $("gameTitle").textContent="Reaction Rush";
  addText(root,"p","Wait for the panel to turn green, then click as quickly as you can.");
  const b=addText(root,"button","Start round");b.className="primary big-action";
  const result=addText(root,"p","Your best reaction starts here.");let started=0,timer=null,ready=false;
  b.onclick=()=>{clearTimeout(timer);ready=false;b.disabled=true;b.textContent="Wait...";b.style.background="#a34b73";
    timer=setTimeout(()=>{ready=true;started=performance.now();b.disabled=false;b.textContent="CLICK NOW!";b.style.background="#168b64";},1200+Math.random()*2800);};
  b.addEventListener("click",async()=>{if(ready){const ms=Math.round(performance.now()-started);ready=false;b.disabled=false;b.textContent="Try again";b.style.background="";result.textContent=`Your reaction: ${ms} ms`;if(ms<600)await claimCoins(5);}else if(b.textContent==="Wait..."){clearTimeout(timer);b.disabled=false;b.textContent="Too early — try again";result.textContent="Wait until it turns green!";}});
}
function clickerGame(root){
  $("gameTitle").textContent="Coin Clicker";
  addText(root,"p","Click the orb 20 times. Complete the round to earn a small coin reward.");
  let n=0;const score=addText(root,"h2","0 / 20");const b=addText(root,"button","✦");b.className="primary big-action";
  b.onclick=async()=>{if(n>=20)return;n++;score.textContent=`${n} / 20`;if(n===20){b.disabled=true;b.textContent="Round complete!";await claimCoins(5);}};
}
function ticTacToe(root){
  $("gameTitle").textContent="Tic-Tac-Toe";
  let board=Array(9).fill(""),turn="X",done=false;const status=addText(root,"p","Player X's turn");
  const grid=document.createElement("div");grid.style.cssText="display:grid;grid-template-columns:repeat(3,75px);gap:7px;justify-content:center;margin:20px auto";root.append(grid);
  const cells=[];
  function winner(){for(const [a,b,c] of [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]])if(board[a]&&board[a]===board[b]&&board[a]===board[c])return board[a];return board.every(Boolean)?"draw":null;}
  function render(){grid.innerHTML="";board.forEach((v,i)=>{const b=addText(grid,"button",v||" ");b.className="ghost";b.style.cssText="height:75px;font-size:25px";b.onclick=()=>{if(done||board[i])return;board[i]=turn;const w=winner();if(w){done=true;status.textContent=w==="draw"?"It's a draw!":`Player ${w} wins!`;if(w!=="draw")claimCoins(2);}else{turn=turn==="X"?"O":"X";status.textContent=`Player ${turn}'s turn`; }render();};});}
  const reset=addText(root,"button","Restart");reset.className="primary";reset.onclick=()=>{board=Array(9).fill("");turn="X";done=false;status.textContent="Player X's turn";render();};render();
}
(async()=>{
  if(SUPABASE_URL.startsWith("YOUR_")){say("authMessage","Setup needed: add your Supabase URL and anon key in app.js.");return;}
  const {data:{session}}=await db.auth.getSession();
  if(session)try{await showApp(session.user);}catch(e){console.error(e);say("authMessage","Could not load your profile: "+e.message);}
})();
