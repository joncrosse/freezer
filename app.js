import {createClient} from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://nmlkjzwurerptiuoujpf.supabase.co";
const SUPABASE_KEY = "sb_publishable_UEoax_7AO2Wis7vdf7KimA_5xZNcjjv";
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const SHELVES = ["Top", "Middle", "Bottom", "Basket", "Door"];

const loginView = document.getElementById("login-view");
const inventoryView = document.getElementById("inventory-view");
const loginForm = document.getElementById("login-form");
const loginButton = document.getElementById("login-button");
const loginError = document.getElementById("login-error");
const logoutButton = document.getElementById("logout-button");
const listStatus = document.getElementById("list-status");
const itemList = document.getElementById("item-list");
const addForm = document.getElementById("add-form");
const addButton = document.getElementById("add-button");
const addError = document.getElementById("add-error");
const addFrozenOn = document.getElementById("add-frozen-on");

const colorPanel = document.getElementById("color-panel");
const colorForm = document.getElementById("color-form");
const colorError = document.getElementById("color-error");

const colorFields = ["bg", "shelf"].map((name) => ({
  name,
  hex: document.getElementById(`${name}-hex`),
  picker: document.getElementById(`${name}-picker`),
}));

// Keep each text box and picker in sync
for (const { hex, picker } of colorFields) {
  picker.addEventListener("input", () => { hex.value = picker.value; });
  hex.addEventListener("input", () => {
    if (hex.checkValidity()) picker.value = hex.value;
  });
}

// Dark text on light colors, white text on dark colors
function textOn(color) {
  const n = parseInt(color.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? "#1d2330" : "#ffffff";
}

function applyColors(settings) {
  const root = document.documentElement.style;
  for (const { name, hex, picker } of colorFields) {
    const color = settings[`${name}_color`];
    root.setProperty(`--${name}`, color);
    root.setProperty(`--on-${name}`, textOn(color));
    if (!colorPanel.open) hex.value = picker.value = color;
  }
}

async function loadColors() {
  const { data, error } = await supabase.from("settings").select("*").single();
  if (error) return console.error("colors:", error.message);
  applyColors(data);
}

colorForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  colorError.textContent = "";
  const { data, error } = await supabase
    .from("settings")
    .update({ bg_color: colorFields[0].hex.value, shelf_color: colorFields[1].hex.value })
    .eq("id", 1)
    .select()
    .single();
  if (error) {
    colorError.textContent = `Couldn't save: ${error.message}`;
    return;
  }
  applyColors(data);
  colorPanel.open = false;
});

const searchBox = document.getElementById("search");
const closedShelves = new Set();   // empty = all collapsed
let allItems = [];

searchBox.addEventListener("input", renderItems);

const addShelf = document.getElementById("add-shelf");
for (const name of SHELVES){
    addShelf.append(new Option(name, name))
}

supabase.auth.onAuthStateChange((event, session) =>{
    console.log("auth event:", event);
    loginView.hidden = Boolean(session);
    inventoryView.hidden = !session;

    if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN")){
        setTimeout(() => {
            scheduleReload();
            startRealtime();
        }, 0);
    }
    if (!session) {
        stopRealtime();
        itemList.replaceChildren();
        allItems = [];
        searchBox.value = "";
    }
});

function daysAgo(dateString){
    const [y,m,d] = dateString.split("-").map(Number);
    const frozen = new Date(y,m -1, d);

    const today = new Date();
    today.setHours(0,0,0,0);

    const days = Math.round((today - frozen)/ 86_400_000);
    if (days === 0) return "today";
    if (days === 1) return "yesterday";

    return `${days} days ago`;
}

function localToday(){
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

addForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    addError.textContent = "";
    addButton.disabled = true;

    const unit = document.getElementById("add-unit").value.trim();

    const { error } = await supabase.from("items").insert({
        name: document.getElementById("add-name").value.trim(),
        quantity: Number(document.getElementById("add-quantity").value),
        unit: unit || null,
        shelf: addShelf.value,
        frozen_on: addFrozenOn.value,
    });

    addButton.disabled = false;
    if (error) {
        addError.textContent = `Couldn't add item: ${error.message}`;
        return;
    }

    closedShelves.delete(addShelf.value);
    addForm.reset();
    addFrozenOn.value = localToday();
    loadItems();
});

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !inventoryView.hidden){
        scheduleReload();
    }
});

loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.textContent = "";
    loginButton.disabled = true;

    const { error } = await supabase.auth.signInWithPassword({
        email: document.getElementById("email").value,
        password: document.getElementById("password").value,
    });

    loginButton.disabled = false;
    if(error) {
        loginError.textContent = error.message;
    } else {
        loginForm.reset();
    }
});

logoutButton.addEventListener("click", async () => {
    const { error } = await supabase.auth.signOut();
    if (error) console.error("logout failed:", error.message);
});

let itemsChannel = null;
let reloadTimer = null;

function scheduleReload(){
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {loadItems(); loadColors();}, 300);
}

function startRealtime(){
    if (itemsChannel) return;

    itemsChannel = supabase
        .channel("items-changes")
        .on(
            "postgres_changes",
            {event: "*", schema: "public", table: "items"},
            (payload) => {
                console.log("realtime:", payload.eventType, payload);
                scheduleReload();
            }
        )
        .subscribe((status) => {
            console.log("realtime status:", status);
            if (status === "SUBSCRIBED") scheduleReload();
        })
}

function stopRealtime(){
    if (!itemsChannel) return;
    supabase.removeChannel(itemsChannel);
    itemsChannel = null;
}

async function loadItems(){
    if (!addForm.closest("details").open) addFrozenOn.value = localToday()
    listStatus.textContent = "Loading...";

    const { data: items, error } = await supabase
        .from("items")
        .select("*")
        .order("frozen_on", {ascending: true});

    if (error) {
        listStatus.textContent = `Couldn't load items: ${error.message}`;
        return;
    }

    allItems = items;
    renderItems();
}

function renderItems(){
    itemList.replaceChildren();
    const term = searchBox.value.trim().toLowerCase();
    const matches = allItems.filter((item) => item.name.toLowerCase().includes(term));

    if (matches.length === 0){
        listStatus.textContent = term ? "No matching items." : "The freezer is empty.";
        return;
    }
    listStatus.textContent="";

    const byShelf = new Map(SHELVES.map((shelf) => [shelf, []]));
    for (const item of matches){
        byShelf.get(item.shelf).push(item);
    }

    for (const [shelf, shelfItems] of byShelf){
        if (shelfItems.length === 0) continue;
        const isOpen = term !== "" || !closedShelves.has(shelf);

        const section = document.createElement("section");
        section.dataset.shelf = shelf;
        
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "shelf-toggle";
        toggle.dataset.action = "toggle-shelf";
        toggle.setAttribute("aria-expanded", String(isOpen));
        toggle.textContent = `${shelf} (${shelfItems.length})`;


        const heading = document.createElement("h3");
        heading.append(toggle);
        
        const ul = document.createElement("ul");
        ul.hidden = !isOpen;
        for (const item of shelfItems) ul.append(renderItem(item));

        section.append(heading, ul);
        itemList.append(section);
    }
}

function renderItem(item) {
    const li = document.createElement("li");
    li.dataset.id = item.id;
    if (item.quantity === 0) li.classList.add("empty");

    const label = document.createElement("span");
    const qty = item.unit ? `${item.quantity} ${item.unit}` : `${item.quantity}`;
    label.textContent = `${item.name}: ${qty} (frozen ${daysAgo(item.frozen_on)})`;

    const minus = makeButton("−", "decrement", `Remove one ${item.name}`);
    minus.disabled = item.quantity === 0;
    const plus = makeButton("+", "increment", `Add one ${item.name}`);
    
    const shelf = makeShelfSelect(item.shelf);
    shelf.dataset.action = "shelf";
    shelf.setAttribute("aria-label", `Shelf for ${item.name}`);

    li.append(label, minus, plus, shelf);

    if (item.quantity === 0) {
        const remove = makeButton("remove", "delete", `Remove ${item.name} from list.`);
        li.append(remove);
    }

    return li;
}

function makeButton(text, action, ariaLabel){
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.dataset.action = action;
    button.setAttribute("aria-label", ariaLabel);
    return button;
}

function makeShelfSelect(current){
    const select = document.createElement("select");
    for (const name of SHELVES){
        select.append(new Option(name, name));
    }
    select.value = current;
    return select;
}

itemList.addEventListener("click", async (e) => {
    const button = e.target.closest("button[data-action]");
    if (!button) return;

    const action = button.dataset.action;

    if (action === "toggle-shelf"){
        if (searchBox.value.trim()) return;
        const shelf = button.closest("section").dataset.shelf;
        if (closedShelves.has(shelf)) closedShelves.delete(shelf);
        else closedShelves.add(shelf);
        renderItems();
        return;
    }

    const id = button.closest("li").dataset.id;
    button.disabled = true
    
    let result;
    if (action === "delete"){
        result = await supabase.from("items").delete().eq("id", id).select();
    } else {
        const delta = action === "increment" ? 1 : -1;
        result = await supabase.rpc("adjust_quantity", { item_id: id, delta});
    }

    if (result.error){
        button.disabled = false;
        listStatus.textContent = `Couldn't update: ${result.error.message}`;
        return;
    }
    if (action === "delete" && result.data.length === 0) {
        await loadItems();
        listStatus.textContent = "Item wasn't removed. Its quantity may have changed.";
        return;
    }
    loadItems();
})

itemList.addEventListener("change", async (e) => {
    if (e.target.dataset.action !== "shelf") return;

    const id = e.target.closest("li").dataset.id;
    const { data, error } = await supabase
        .from("items")
        .update({shelf: e.target.value})
        .eq("id", id)
        .select();

    if (error || data.length === 0){
        await loadItems();
        listStatus.textContent = `Couldn't move item: ${error?.message ?? "item not found"}`;
        return;
    }
    closedShelves.delete(e.target.value);
    loadItems();
});
