import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ใส่ Project URL และ anon/publishable key จาก Supabase Dashboard
const SUPABASE_URL = "https://dgqugxsrnujidmbwywvh.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_DQVycJQdwWSpLO2N3IVIZQ_Ob5tVzyq";
const configured = SUPABASE_URL.includes(".supabase.co") && !SUPABASE_URL.includes("YOUR_PROJECT") && !SUPABASE_ANON_KEY.startsWith("YOUR_");
const BUCKET = "private-docs";
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let currentUser=null, userRole="staff", customers=[], loans=[], paymentsByLoan={}, shop={};
const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB"}).format(Number(n||0));
const today = () => new Date().toLocaleDateString("en-CA");
const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(s){$("toast").textContent=s;$("toast").style.display="block";setTimeout(()=>$("toast").style.display="none",2600)}
function msg(id,s){$(id).textContent=s}
function showPage(name){document.querySelectorAll(".page").forEach(x=>x.classList.add("hidden"));$("page-"+name).classList.remove("hidden");document.querySelectorAll(".nav button").forEach(b=>b.classList.toggle("active",b.dataset.page===name));if(name==="customers")renderCustomers();if(name==="loans")fillCustomers();if(name==="payments")fillPaymentLoans();if(name==="records")renderRecords()}
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>showPage(b.dataset.page)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showPage(b.dataset.go)));
document.querySelectorAll("[data-cancel]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.cancel).classList.add("hidden")));
$("menuBtn").onclick=()=>$("nav").classList.toggle("hidden");
// สมัคร/เข้าสู่ระบบด้วยเบอร์ไทย โดยสร้างอีเมลภายในสำหรับ Supabase Auth
// อีเมลภายในนี้ไม่ใช่อีเมลจริงและไม่มีการส่งข้อความออกไป
function normalizeThaiPhone(value){
  let raw=String(value||"").trim().replace(/[\s().-]/g,"");
  if(raw.startsWith("00"))raw=raw.slice(2);
  let digits=raw.replace(/\D/g,"");
  if(/^0[0-9]{9}$/.test(digits))digits="66"+digits.slice(1);
  if(!/^66[0-9]{9}$/.test(digits))throw new Error("กรุณากรอกเบอร์มือถือไทย 10 หลัก หรือ +66 ตามด้วยเบอร์ 9 หลัก");
  return {digits,e164:"+"+digits};
}
function phoneAuthEmail(phone){return `phone-${phone.digits}@${new URL(SUPABASE_URL).hostname}`}
function authLoginIdentity(value){const text=String(value||"").trim();if(text.includes("@"))return {email:text.toLowerCase()};return {email:phoneAuthEmail(normalizeThaiPhone(text))}}
let authMode="login",lastHandledUserId=null;
function setAuthMode(mode){
  authMode=mode;
  const signup=mode==="signup";
  $("signupConfirmWrap").classList.toggle("hidden",!signup);
  $("loginBtn").classList.toggle("hidden",signup);
  $("signupBtn").classList.toggle("hidden",!signup);
  $("authModeBtn").textContent=signup?"กลับไปเข้าสู่ระบบ":"ยังไม่มีบัญชี? สมัครสมาชิก";
  $("authPassword").setAttribute("autocomplete",signup?"new-password":"current-password");
  msg("loginMsg","");
}
$("authModeBtn").onclick=()=>setAuthMode(authMode==="login"?"signup":"login");
$("loginBtn").onclick=async()=>{
  if(!configured){msg("loginMsg","กรุณาตั้งค่า Supabase URL และ publishable key ก่อน");return}
  try{
    const identity=authLoginIdentity($("authPhone").value),password=$("authPassword").value;
    if(!password)throw new Error("กรุณากรอกรหัสผ่าน");
    $("loginBtn").disabled=true;
    const {error}=await supabase.auth.signInWithPassword({...identity,password});
    if(error)throw error;
    msg("loginMsg","กำลังเข้าสู่ระบบ...");
  }catch(e){msg("loginMsg",e.message.includes("Invalid login")?"เบอร์โทรหรือรหัสผ่านไม่ถูกต้อง":e.message)}
  finally{$("loginBtn").disabled=false}
};
$("signupBtn").onclick=async()=>{
  if(!configured){msg("loginMsg","กรุณาตั้งค่า Supabase URL และ publishable key ก่อน");return}
  try{
    const phone=normalizeThaiPhone($("authPhone").value);
    const password=$("authPassword").value,confirm=$("signupPasswordConfirm").value;
    if(password.length<8)throw new Error("รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร");
    if(password!==confirm)throw new Error("รหัสผ่านทั้งสองช่องไม่ตรงกัน");
    $("signupBtn").disabled=true;
    const {data,error}=await supabase.auth.signUp({
      email:phoneAuthEmail(phone),password,
      options:{data:{phone_number:phone.e164}}
    });
    if(error){if(/already registered/i.test(error.message))throw new Error("เบอร์นี้สมัครสมาชิกแล้ว กรุณาเข้าสู่ระบบ");throw error}
    if(!data.session){
      msg("loginMsg","บัญชีถูกสร้างแล้ว แต่ Supabase ยังเปิดการยืนยันอีเมลอยู่ กรุณาปิด Confirm email ตามคู่มือ แล้วจึงสมัครใหม่");
      return;
    }
    msg("loginMsg","สมัครสำเร็จ กำลังตรวจสอบสิทธิ์บัญชี...");
  }catch(e){msg("loginMsg",e.message)}
  finally{$("signupBtn").disabled=false}
};
async function signOut(){await supabase.auth.signOut()}
$("logoutBtn").onclick=signOut;
$("pendingLogoutBtn").onclick=signOut;
$("copyPendingUidBtn").onclick=async()=>{try{await navigator.clipboard.writeText($("pendingUid").value);toast("คัดลอก UID แล้ว")}catch{toast("คัดลอกไม่ได้ กรุณาเลือกและคัดลอก UID เอง")}};
async function handleAuthSession(session){
  const user=session?.user||null;
  if(!user){lastHandledUserId=null;currentUser=null;$("app").classList.add("hidden");$("pendingAccess").classList.add("hidden");$("login").classList.remove("hidden");return}
  if(lastHandledUserId===user.id)return;
  lastHandledUserId=user.id;currentUser=user;
  $("login").classList.add("hidden");$("app").classList.add("hidden");$("pendingAccess").classList.add("hidden");
  try{
    const {data:profile,error}=await supabase.from("profiles").select("role,display_name,phone_number").eq("id",user.id).single();
    if(error||!profile)throw new Error("ไม่พบโปรไฟล์ผู้ใช้ กรุณาตรวจสอบ migration สำหรับระบบสมัครสมาชิก");
    userRole=profile.role||"user";
    if(!["admin","staff"].includes(userRole)){
      $("pendingPhone").textContent=`เบอร์ ${profile.phone_number||"ของคุณ"} · สถานะ: รออนุมัติ`;
      $("pendingUid").value=user.id;
      $("pendingAccess").classList.remove("hidden");
      return;
    }
    $("app").classList.remove("hidden");
    await loadAll(profile);
  }catch(e){
    $("login").classList.remove("hidden");
    msg("loginMsg","เปิดบัญชีไม่สำเร็จ: "+e.message);
  }
}
if(configured){
  supabase.auth.onAuthStateChange((_event,session)=>{queueMicrotask(()=>handleAuthSession(session).catch(e=>toast(e.message)))});
  supabase.auth.getSession().then(({data,error})=>{if(error)throw error;return handleAuthSession(data.session)}).catch(e=>msg("loginMsg",e.message));
}else msg("loginMsg","โหมดเตรียมติดตั้ง: ตั้งค่า Supabase ตามคู่มือ README.md");
async function loadAll(profile){
  if(!profile){const {data,error}=await supabase.from("profiles").select("role,display_name,phone_number").eq("id",currentUser.id).single();if(error)throw error;profile=data}
  userRole=profile.role||"user";
  $("userLabel").textContent=(profile.display_name||profile.phone_number||"ผู้ใช้งาน")+" · "+userRole;
  msg("roleInfo","สิทธิ์ปัจจุบัน: "+userRole);
  $("saveShopBtn").disabled=userRole!=="admin";
  if(userRole==="admin")await loadAdminUsers();
  else $("userAdminPanel").classList.add("hidden");
  await Promise.all([loadCustomers(),loadLoans(),loadShop()]);await loadPayments();renderDashboard();
}
async function loadAdminUsers(){
  const panel=$("userAdminPanel"),list=$("userAdminList");
  if(userRole!=="admin"){panel.classList.add("hidden");return}
  panel.classList.remove("hidden");list.textContent="กำลังโหลดผู้ใช้งาน...";
  const {data,error}=await supabase.from("profiles").select("id,display_name,role,phone_number,created_at").order("created_at",{ascending:false});
  if(error){list.textContent="โหลดรายชื่อไม่สำเร็จ: "+error.message;return}
  if(!data?.length){list.innerHTML='<div class="empty">ยังไม่มีผู้ใช้งาน</div>';return}
  list.innerHTML=data.map(p=>{
    const label=esc(p.phone_number||p.display_name||p.id);
    if(p.role==="admin")return `<div class="user-admin-row"><div><b>${label}</b><small>ผู้ดูแลระบบ</small></div><span class="status paid">admin</span></div>`;
    return `<div class="user-admin-row"><div><b>${label}</b><small>${esc(p.display_name||"ผู้ใช้ใหม่")} · ${esc(p.id.slice(0,8))}</small></div><select data-role-user="${esc(p.id)}" aria-label="กำหนดสิทธิ์"><option value="user" ${p.role==="user"?"selected":""}>รออนุมัติ</option><option value="staff" ${p.role==="staff"?"selected":""}>พนักงาน</option></select><button class="secondary" data-save-user="${esc(p.id)}">บันทึก</button></div>`;
  }).join("");
}
$("userAdminList").addEventListener("click",async e=>{
  const button=e.target.closest("[data-save-user]");if(!button)return;
  const id=button.dataset.saveUser,select=$("userAdminList").querySelector(`[data-role-user="${CSS.escape(id)}"]`);
  if(!select)return;
  button.disabled=true;
  try{const {error}=await supabase.from("profiles").update({role:select.value}).eq("id",id);if(error)throw error;toast("บันทึกสิทธิ์ผู้ใช้แล้ว");await loadAdminUsers()}
  catch(err){toast("บันทึกไม่สำเร็จ: "+err.message);button.disabled=false}
});
async function loadCustomers(){const {data,error}=await supabase.from("customers").select("*").order("created_at",{ascending:false});if(error)throw error;customers=data||[]}
async function loadLoans(){const {data,error}=await supabase.from("loans").select("*").order("created_at",{ascending:false});if(error)throw error;loans=data||[]}
async function loadPayments(){paymentsByLoan={};if(!loans.length)return;const ids=loans.map(l=>l.id);const {data,error}=await supabase.from("payments").select("*").in("loan_id",ids).order("paid_at",{ascending:false});if(error)throw error;(data||[]).forEach(p=>(paymentsByLoan[p.loan_id]??=[]).push(p))}
async function loadShop(){const {data,error}=await supabase.from("shop_settings").select("*").eq("id",1).maybeSingle();if(error)throw error;shop=data||{};$("shopName").value=shop.name||"";$("shopAddress").value=shop.address||"";$("shopPhone").value=shop.phone||""}
async function uploadPrivate(file,path){if(!file)return "";if(!file.type.startsWith("image/"))throw new Error("อนุญาตเฉพาะไฟล์รูปภาพ");if(file.size>5*1024*1024)throw new Error("รูปภาพต้องมีขนาดไม่เกิน 5 MB");const {error}=await supabase.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:true});if(error)throw error;return path}
async function viewPrivatePhoto(path){if(!path)return;const {data,error}=await supabase.storage.from(BUCKET).createSignedUrl(path,60);if(error){toast("เปิดรูปไม่ได้: "+error.message);return}window.open(data.signedUrl,"_blank","noopener")}
window.viewPrivatePhoto=viewPrivatePhoto;
$("newCustomerBtn").onclick=()=>{$("customerForm").classList.remove("hidden");$("customerFormTitle").textContent="เพิ่มลูกค้า";$("customerId").value="";["citizenId","customerName","customerPhone","customerAddress"].forEach(x=>$(x).value="");$("idCardPhoto").value="";$("customerExtraPhoto").value=""};
$("saveCustomerBtn").onclick=async()=>{try{const cid=$("citizenId").value.replace(/\D/g,"");if(cid&&cid.length!==13)throw Error("เลขบัตรประชาชนต้องมี 13 หลัก หรือเว้นว่างหากไม่จำเป็น");if(!$("customerName").value.trim())throw Error("กรุณากรอกชื่อ-นามสกุล");const id=$("customerId").value||crypto.randomUUID();const old=customers.find(x=>x.id===id)||{};const idPath=$("idCardPhoto").files[0]?await uploadPrivate($("idCardPhoto").files[0],`customers/${id}/id-card-${Date.now()}`):old.id_card_path||null;const extraPath=$("customerExtraPhoto").files[0]?await uploadPrivate($("customerExtraPhoto").files[0],`customers/${id}/extra-${Date.now()}`):old.extra_path||null;const row={id,citizen_id:cid||null,name:$("customerName").value.trim(),phone:$("customerPhone").value.trim(),address:$("customerAddress").value.trim(),id_card_path:idPath,extra_path:extraPath,created_by:currentUser.id};const {error}=await supabase.from("customers").upsert(row);if(error)throw error;$("customerForm").classList.add("hidden");await loadCustomers();renderCustomers();fillCustomers();toast("บันทึกลูกค้าแล้ว")}catch(e){msg("customerMsg",e.message)}};
function renderCustomers(){const q=($("customerSearch").value||"").toLowerCase();const rows=customers.filter(c=>(c.name||"").toLowerCase().includes(q)||(c.citizen_id||"").includes(q));$("customerList").innerHTML=rows.length?rows.map(c=>`<div class="record-card"><b>${esc(c.name)}</b><div class="muted">${esc(c.citizen_id||"ไม่ระบุเลขบัตร")} · ${esc(c.phone||"-")}</div><div>${esc(c.address||"")}</div><div class="actions">${c.id_card_path?`<button class="secondary" onclick="viewPrivatePhoto('${esc(c.id_card_path)}')">ดูรูปบัตร</button>`:""}${c.extra_path?`<button class="secondary" onclick="viewPrivatePhoto('${esc(c.extra_path)}')">ดูรูปเพิ่มเติม</button>`:""}</div></div>`).join(""):`<div class="empty">ยังไม่มีข้อมูลลูกค้า</div>`}
$("customerSearch").oninput=renderCustomers;
function fillCustomers(){$("loanCustomer").innerHTML='<option value="">เลือกลูกค้า</option>'+customers.map(c=>`<option value="${c.id}">${esc(c.name)} (${esc(c.citizen_id||"ไม่ระบุเลขบัตร")})</option>`).join("")}
function addProductRow(){const d=document.createElement("div");d.className="product-row";d.innerHTML=`<label>สูตรปุ๋ย<input class="p-name" placeholder="เช่น 15-15-15"></label><label>จำนวน<input class="p-qty" type="number" min="0" step="1" value="1"></label><label>ราคาต่อกระสอบ<input class="p-price" type="number" min="0" step="0.01" placeholder="0"></label><button class="remove" type="button">ลบ</button>`;d.querySelectorAll("input").forEach(i=>i.oninput=calcTotal);d.querySelector(".remove").onclick=()=>{d.remove();calcTotal()};$("productRows").append(d);calcTotal()}
function calcTotal(){let total=0;document.querySelectorAll(".product-row").forEach(r=>total+=(+r.querySelector(".p-qty").value||0)*(+r.querySelector(".p-price").value||0));$("loanTotal").textContent=money(total);return total}
$("addProductRow").onclick=addProductRow;addProductRow();$("loanDate").value=today();$("paymentDate").value=today();
$("repayType").onchange=()=>$("dueDateWrap").classList.toggle("hidden",$("repayType").value!=="custom"&&$("repayType").value!=="monthly");
$("saveLoanBtn").onclick=async()=>{try{const customer=customers.find(c=>c.id===$("loanCustomer").value);if(!customer)throw Error("กรุณาเลือกลูกค้า");const items=[...document.querySelectorAll(".product-row")].map(r=>({name:r.querySelector(".p-name").value.trim(),qty:+r.querySelector(".p-qty").value,unitPrice:+r.querySelector(".p-price").value})).filter(x=>x.name&&x.qty>0&&x.unitPrice>0).map(x=>({...x,total:x.qty*x.unitPrice}));if(!items.length)throw Error("กรุณากรอกรายการปุ๋ยและราคาที่มากกว่า 0");if(!$("consentCheck").checked)throw Error("กรุณายืนยันว่าได้แจ้งวัตถุประสงค์การเก็บข้อมูลแล้ว");const total=items.reduce((a,x)=>a+x.total,0),id=crypto.randomUUID();const photo=$("deliveryPhoto").files[0]?await uploadPrivate($("deliveryPhoto").files[0],`loans/${id}/delivery-${Date.now()}`):null;const row={id,customer_id:customer.id,customer_name:customer.name,citizen_id:customer.citizen_id||null,items,total,paid:0,balance:total,status:"unpaid",loan_date:$("loanDate").value,repay_type:$("repayType").value,due_date:$("dueDate").value||null,note:$("loanNote").value.trim(),delivery_photo_path:photo,created_by:currentUser.id};const {error}=await supabase.from("loans").insert(row);if(error)throw error;await loadLoans();renderDashboard();printDocument(id,"contract");toast("สร้างสัญญาแล้ว");msg("loanMsg","บันทึกสำเร็จแล้ว")}catch(e){msg("loanMsg",e.message)}};
function fillPaymentLoans(){const open=loans.filter(l=>Number(l.balance)>0);$("paymentLoan").innerHTML='<option value="">เลือกสัญญา</option>'+open.map(l=>`<option value="${l.id}">${esc(l.customer_name)} · ${money(l.balance)}</option>`).join("")}
$("paymentLoan").onchange=()=>{const l=loans.find(x=>x.id===$("paymentLoan").value);$("paymentBalance").innerHTML=l?`ยอดตามสัญญา ${money(l.total)} · ชำระแล้ว ${money(l.paid)}<br><b>คงเหลือ ${money(l.balance)}</b>`:"เลือกสัญญาเพื่อดูยอดคงเหลือ"};
$("savePaymentBtn").onclick=async()=>{try{const id=$("paymentLoan").value,amount=Number($("paymentAmount").value);if(!id)throw Error("กรุณาเลือกสัญญา");if(!(amount>0))throw Error("จำนวนเงินต้องมากกว่า 0");const {data,error}=await supabase.rpc("record_payment",{p_loan_id:id,p_amount:amount,p_paid_at:$("paymentDate").value,p_method:$("paymentMethod").value,p_note:$("paymentNote").value.trim()});if(error)throw error;await loadLoans();await loadPayments();fillPaymentLoans();renderDashboard();renderRecords();$("paymentAmount").value="";msg("paymentMsg",`บันทึกแล้ว · คงเหลือ ${money(data?.balance)}`);toast("บันทึกการชำระแล้ว")}catch(e){msg("paymentMsg",e.message)}};
function renderDashboard(){const total=loans.reduce((a,l)=>a+Number(l.total||0),0),paid=loans.reduce((a,l)=>a+Number(l.paid||0),0);$("statLoans").textContent=money(total);$("statPaid").textContent=money(paid);$("statDue").textContent=money(total-paid);$("statCount").textContent=loans.length;$("recentList").innerHTML=loans.length?`<table><thead><tr><th>ลูกค้า</th><th>วันที่</th><th>ยอด</th><th>คงเหลือ</th></tr></thead><tbody>${loans.slice(0,8).map(l=>`<tr><td>${esc(l.customer_name)}</td><td>${esc(l.loan_date||"")}</td><td>${money(l.total)}</td><td>${money(l.balance)}</td></tr>`).join("")}</tbody></table>`:'<div class="empty">ยังไม่มีรายการสินเชื่อ</div>'}
function renderRecords(){const q=($("recordSearch").value||"").toLowerCase();const rows=loans.filter(l=>(l.customer_name||"").toLowerCase().includes(q)||l.id.toLowerCase().includes(q));$("recordList").innerHTML=rows.length?rows.map(l=>`<div class="record-card"><div class="row"><b>${esc(l.customer_name)}</b><span class="status ${l.status==="paid"?"paid":""}">${l.status==="paid"?"ชำระครบ":l.status==="partial"?"ชำระบางส่วน":"ค้างชำระ"}</span></div><div class="muted">เลขที่ ${esc(l.id.slice(0,8).toUpperCase())} · ${esc(l.loan_date||"")}</div><div>ยอด ${money(l.total)} · รับแล้ว ${money(l.paid)} · คงเหลือ ${money(l.balance)}</div>${l.delivery_photo_path?`<button class="secondary" onclick="viewPrivatePhoto('${esc(l.delivery_photo_path)}')">ดูรูปส่งมอบ</button>`:""}<button class="secondary" onclick="window.printLoan('${l.id}','receipt')">ใบเสร็จ</button><button class="secondary" onclick="window.printLoan('${l.id}','contract')">สัญญา</button></div>`).join(""):'<div class="empty">ไม่พบรายการ</div>'}
$("recordSearch").oninput=renderRecords;window.printLoan=(id,type)=>printDocument(id,type);
function printDocument(id,type){const l=loans.find(x=>x.id===id);if(!l)return;const c=customers.find(x=>x.id===l.customer_id)||{};const s=shop;const rows=(l.items||[]).map(x=>`<tr><td>${esc(x.name)}</td><td>${x.qty}</td><td>${money(x.unitPrice)}</td><td>${money(x.total)}</td></tr>`).join("");const title=type==="receipt"?"ใบเสร็จรับเงิน / ใบรับสินค้า":"สัญญาซื้อปุ๋ยแบบให้สินเชื่อ";const paymentRows=(paymentsByLoan[id]||[]).map(p=>`<tr><td>${esc(p.paid_at||"")}</td><td>${esc(p.method||"")}</td><td>${money(p.amount)}</td></tr>`).join("");const html=`<!doctype html><html lang="th"><meta charset="utf-8"><title>${title}</title><style>body{font-family:Tahoma,sans-serif;color:#111;padding:25px;font-size:14px}h2,h3{text-align:center;margin:5px}p{line-height:1.7}.meta{display:flex;justify-content:space-between;margin:20px 0}table{width:100%;border-collapse:collapse;margin:20px 0}td,th{border:1px solid #555;padding:8px;text-align:left}.right{text-align:right}.sign{display:flex;justify-content:space-around;margin-top:65px;text-align:center}.line{border-top:1px solid #333;padding-top:8px;width:38%}.notice{margin-top:25px;font-size:12px}</style><body><h2>${esc(s.name||"ร้านค้า")}</h2><p style="text-align:center">${esc(s.address||"")} ${esc(s.phone||"")}</p><h3>${title}</h3><div class="meta"><span>เลขที่: ${id.slice(0,8).toUpperCase()}</span><span>วันที่: ${esc(l.loan_date||"")}</span></div><p>ผู้ซื้อ: ${esc(c.name||l.customer_name)}<br>เลขบัตรประชาชน: ${esc(c.citizen_id||l.citizen_id||"-")}<br>โทรศัพท์: ${esc(c.phone||"-")}<br>ที่อยู่: ${esc(c.address||"-")}</p><table><thead><tr><th>รายการปุ๋ย</th><th>จำนวน</th><th>ราคาต่อกระสอบ</th><th>รวม</th></tr></thead><tbody>${rows}</tbody></table><h3 class="right">รวมทั้งสิ้น ${money(l.total)} บาท</h3>${type==="contract"?`<p>ผู้ซื้อรับทราบว่าได้รับสินค้าตามรายการข้างต้น และตกลงชำระเงินจำนวน ${money(l.total)} บาท โดยไม่มีดอกเบี้ย กำหนดชำระ: ${l.repay_type==="harvest"?"หลังเก็บเกี่ยว":l.repay_type==="monthly"?"รายเดือน":l.repay_type==="custom"?"วันที่ "+(l.due_date||"ตามตกลง"):"ชำระเต็มจำนวนทันที"}</p><p>หมายเหตุ: ${esc(l.note||"-")}</p>`:`<p>ประวัติการรับชำระ</p><table><tr><th>วันที่</th><th>ช่องทาง</th><th>จำนวน</th></tr>${paymentRows}</table><p>รับชำระแล้ว ${money(l.paid)} บาท · คงเหลือ ${money(l.balance)} บาท</p>`}<div class="sign"><div class="line">ลงชื่อผู้ซื้อ / ผู้รับสินค้า</div><div class="line">ลงชื่อผู้ขาย / ผู้ส่งมอบ</div></div><p class="notice">เอกสารตัวอย่าง โปรดตรวจสอบเงื่อนไขและข้อกำหนดทางกฎหมายก่อนใช้เป็นสัญญาจริง</p><script>window.onload=()=>window.print()<\/script></body></html>`;const w=window.open("","_blank");if(!w){toast("อนุญาตป๊อปอัปเพื่อพิมพ์เอกสาร");return}w.document.write(html);w.document.close()}
$("saveShopBtn").onclick=async()=>{try{const {error}=await supabase.from("shop_settings").upsert({id:1,name:$("shopName").value.trim(),address:$("shopAddress").value.trim(),phone:$("shopPhone").value.trim(),updated_by:currentUser.id});if(error)throw error;toast("บันทึกข้อมูลร้านแล้ว")}catch(e){toast("บันทึกไม่สำเร็จ: "+e.message)}};
if("serviceWorker"in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
