#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

slint::include_modules!();

use rfd::FileDialog;
use serde::{Deserialize, Serialize};
use slint::{ModelRc, SharedString, VecModel};
use std::{cell::RefCell, fs, path::{Path, PathBuf}, rc::Rc, time::{SystemTime, UNIX_EPOCH}};
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize)]
struct Note { id: Uuid, title: String, body: String, folder: Option<Uuid> }
#[derive(Clone, Serialize, Deserialize)]
struct Folder { id: Uuid, name: String }
#[derive(Default, Serialize, Deserialize)]
struct Notebook { version: u8, notes: Vec<Note>, folders: Vec<Folder> }

fn default_path() -> PathBuf { std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_else(|| Path::new(".").to_path_buf()).join("Documents").join("MisNotas.mynotes") }
fn decode(data: &str) -> Result<Notebook, String> { let b: Notebook = serde_json::from_str(data).map_err(|e| e.to_string())?; if b.version == 0 { return Err("Formato de archivo no reconocido".into()); } Ok(b) }
fn load_path(path: &Path) -> Result<Notebook, String> {
    let main = fs::read_to_string(path).ok().and_then(|s| decode(&s).ok());
    if let Some(book) = main { return Ok(book); }
    let tmp = path.with_extension("mynotes.tmp");
    if let Ok(data) = fs::read_to_string(&tmp) { if let Ok(book) = decode(&data) { return Ok(book); } }
    Err("El archivo no existe o está dañado".into())
}
fn persist(path: &Path, book: &Notebook) -> Result<(), String> {
    let data = serde_json::to_string_pretty(book).map_err(|e| e.to_string())?;
    if path.exists() { let _ = fs::copy(path, path.with_extension("mynotes.bak")); }
    let history = path.with_extension("history"); let _ = fs::create_dir_all(&history);
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let _ = fs::write(history.join(format!("{stamp}.json")), &data);
    let temp = path.with_extension("mynotes.tmp"); fs::write(&temp, data).map_err(|e| e.to_string())?;
    if path.exists() { fs::remove_file(path).map_err(|e| e.to_string())?; }
    fs::rename(temp, path).map_err(|e| e.to_string())
}
fn set_model<T: Clone + 'static>(values: Vec<T>) -> ModelRc<T> { ModelRc::new(VecModel::from(values)) }
fn refresh(ui: &MainWindow, book: &Notebook, query: &str, folder: i32, visible: &Rc<RefCell<Vec<Uuid>>>) {
    let q = query.to_lowercase();
    let folder_id = if folder >= 0 { book.folders.get(folder as usize).map(|f| f.id) } else { None };
    let ids: Vec<Uuid> = book.notes.iter().filter(|n| folder_id.is_none() || n.folder == folder_id).filter(|n| q.is_empty() || n.title.to_lowercase().contains(&q) || n.body.to_lowercase().contains(&q)).map(|n| n.id).collect();
    *visible.borrow_mut() = ids.clone();
    ui.set_note_titles(set_model(ids.iter().filter_map(|id| book.notes.iter().find(|n| n.id == *id)).map(|n| SharedString::from(if n.title.is_empty() { "Sin título".into() } else { n.title.clone() })).collect()));
    ui.set_note_count(ids.len() as i32);
}
fn refresh_folders(ui: &MainWindow, book: &Notebook) { ui.set_folder_names(set_model(book.folders.iter().map(|f| SharedString::from(f.name.clone())).collect())); }
fn refresh_tabs(ui: &MainWindow, book: &Notebook, tabs: &Rc<RefCell<Vec<Uuid>>>) { ui.set_tab_titles(set_model(tabs.borrow().iter().filter_map(|id| book.notes.iter().find(|n| n.id == *id)).map(|n| SharedString::from(if n.title.is_empty() { "Sin título".into() } else { n.title.clone() })).collect())); }

fn main() -> Result<(), slint::PlatformError> {
    let initial_path = default_path();
    let book = Rc::new(RefCell::new(if initial_path.exists() { load_path(&initial_path).unwrap_or_default() } else { Notebook { version: 1, ..Default::default() } }));
    let current_path = Rc::new(RefCell::new(initial_path));
    let visible = Rc::new(RefCell::new(Vec::<Uuid>::new()));
    let tabs = Rc::new(RefCell::new(Vec::<Uuid>::new()));
    let ui = MainWindow::new()?;
    { let b = book.borrow(); refresh(&ui, &b, "", -1, &visible); refresh_folders(&ui, &b); refresh_tabs(&ui, &b, &tabs); }

    { let book=book.clone(); let path=current_path.clone(); let visible=visible.clone(); let tabs=tabs.clone(); let weak=ui.as_weak(); ui.on_new_note(move || { let mut b=book.borrow_mut(); let folder=weak.upgrade().and_then(|u| { let f=u.get_selected_folder(); if f>=0 { b.folders.get(f as usize).map(|x| x.id) } else { None } }); let n=Note{id:Uuid::new_v4(),title:"Sin título".into(),body:String::new(),folder}; let id=n.id; b.notes.insert(0,n); let _=persist(&path.borrow(),&b); tabs.borrow_mut().retain(|x|*x!=id); tabs.borrow_mut().insert(0,id); if let Some(u)=weak.upgrade(){u.set_search_query("".into());refresh(&u,&b,"",u.get_selected_folder(),&visible);refresh_tabs(&u,&b,&tabs);u.set_selected_note_id(id.to_string().into());u.set_current_title("Sin título".into());u.set_current_body("".into());}}); }
    { let book=book.clone(); let visible=visible.clone(); let tabs=tabs.clone(); let weak=ui.as_weak(); ui.on_select_note(move |i| { let Some(id)=visible.borrow().get(i as usize).copied() else{return}; let mut t=tabs.borrow_mut();if !t.contains(&id){t.push(id);}if let Some(b)=book.borrow().notes.iter().find(|n|n.id==id){if let Some(u)=weak.upgrade(){u.set_selected_note_id(id.to_string().into());u.set_current_title(b.title.clone().into());u.set_current_body(b.body.clone().into());refresh_tabs(&u,&book.borrow(),&tabs);}}}); }
    { let book=book.clone(); let tabs=tabs.clone(); let weak=ui.as_weak(); ui.on_select_tab(move |i| { let Some(id)=tabs.borrow().get(i as usize).copied() else{return}; if let Some(n)=book.borrow().notes.iter().find(|n|n.id==id){if let Some(u)=weak.upgrade(){u.set_selected_note_id(id.to_string().into());u.set_current_title(n.title.clone().into());u.set_current_body(n.body.clone().into());}}}); }
    { let tabs=tabs.clone(); let book=book.clone(); let weak=ui.as_weak(); ui.on_close_tab(move |i| { let mut t=tabs.borrow_mut();if (i as usize)<t.len(){let closed=t.remove(i as usize);if let Some(u)=weak.upgrade(){if u.get_selected_note_id()==closed.to_string(){u.set_selected_note_id(t.last().map(|x|x.to_string()).unwrap_or_default().into());}refresh_tabs(&u,&book.borrow(),&tabs);}}}); }
    { let book=book.clone(); let path=current_path.clone(); let weak=ui.as_weak(); ui.on_title_changed(move|text|{let id=weak.upgrade().map(|u|u.get_selected_note_id().to_string()).unwrap_or_default();let mut b=book.borrow_mut();if let Some(n)=b.notes.iter_mut().find(|n|n.id.to_string()==id){n.title=text.to_string();let _=persist(&path.borrow(),&b);if let Some(u)=weak.upgrade(){u.set_status("Guardado".into());}}}); }
    { let book=book.clone(); let path=current_path.clone(); let weak=ui.as_weak(); ui.on_body_changed(move|text|{let id=weak.upgrade().map(|u|u.get_selected_note_id().to_string()).unwrap_or_default();let mut b=book.borrow_mut();if let Some(n)=b.notes.iter_mut().find(|n|n.id.to_string()==id){n.body=text.to_string();let _=persist(&path.borrow(),&b);if let Some(u)=weak.upgrade(){u.set_status("Guardado".into());}}}); }
    { let book=book.clone(); let visible=visible.clone(); let weak=ui.as_weak(); ui.on_search_changed(move|q|{if let Some(u)=weak.upgrade(){let b=book.borrow();refresh(&u,&b,q.as_str(),u.get_selected_folder(),&visible);}}); }
    { let book=book.clone(); let visible=visible.clone(); let weak=ui.as_weak(); ui.on_select_folder(move|i|{if let Some(u)=weak.upgrade(){u.set_selected_folder(i);let b=book.borrow();refresh(&u,&b,u.get_search_query().as_str(),i,&visible);}}); }
    { let book=book.clone(); let weak=ui.as_weak(); ui.on_rename_folder(move|i|{if let Some(u)=weak.upgrade(){u.set_folder_editing(true);u.set_folder_edit_index(i);u.set_folder_draft(book.borrow().folders.get(i as usize).map(|f|f.name.clone()).unwrap_or_default().into());}}); }
    { let book=book.clone(); let path=current_path.clone(); let weak=ui.as_weak(); ui.on_create_folder(move||{let Some(u)=weak.upgrade()else{return};let name=u.get_folder_draft().to_string();if name.trim().is_empty(){return}let mut b=book.borrow_mut();let edit=u.get_folder_edit_index();if edit>=0{if let Some(f)=b.folders.get_mut(edit as usize){f.name=name;}}else{b.folders.push(Folder{id:Uuid::new_v4(),name});}let _=persist(&path.borrow(),&b);refresh_folders(&u,&b);u.set_folder_editing(false);u.set_folder_edit_index(-1);}); }
    { let book=book.clone(); let path=current_path.clone(); let weak=ui.as_weak(); ui.on_delete_folder(move|i|{let mut b=book.borrow_mut();if let Some(f)=b.folders.get(i as usize){let id=f.id;b.notes.iter_mut().filter(|n|n.folder==Some(id)).for_each(|n|n.folder=None);}if (i as usize)<b.folders.len(){b.folders.remove(i as usize);}let _=persist(&path.borrow(),&b);if let Some(u)=weak.upgrade(){u.set_selected_folder(-1);refresh_folders(&u,&b);}}); }
    { let book=book.clone(); let path=current_path.clone(); let weak=ui.as_weak(); ui.on_move_note(move|folder|{let id=weak.upgrade().map(|u|u.get_selected_note_id().to_string()).unwrap_or_default();let mut b=book.borrow_mut();let folder_id=if folder>=0{b.folders.get(folder as usize).map(|f|f.id)}else{None};if let Some(n)=b.notes.iter_mut().find(|n|n.id.to_string()==id){n.folder=folder_id;let _=persist(&path.borrow(),&b);}}); }
    { let book=book.clone(); let path=current_path.clone(); let visible=visible.clone(); let tabs=tabs.clone(); let weak=ui.as_weak(); ui.on_open_file(move||{let Some(p)=FileDialog::new().add_filter("Mis notas",&["mynotes"]).pick_file()else{return};match load_path(&p){Ok(new_book)=>{*book.borrow_mut()=new_book;*path.borrow_mut()=p;tabs.borrow_mut().clear();if let Some(u)=weak.upgrade(){u.set_selected_note_id("".into());u.set_selected_folder(-1);refresh(&u,&book.borrow(),"",-1,&visible);refresh_folders(&u,&book.borrow());refresh_tabs(&u,&book.borrow(),&tabs);u.set_status("Archivo abierto".into());}},Err(_)=>{if let Some(u)=weak.upgrade(){u.set_status("Archivo no válido".into());}}}}); }
    { let book=book.clone(); let path=current_path.clone(); let weak=ui.as_weak(); ui.on_save_as(move||{let Some(p)=FileDialog::new().add_filter("Mis notas",&["mynotes"]).set_file_name("MisNotas.mynotes").save_file()else{return};let b=book.borrow();if persist(&p,&b).is_ok(){*path.borrow_mut()=p;if let Some(u)=weak.upgrade(){u.set_status("Guardado como…".into());}}}); }
    ui.run()
}

