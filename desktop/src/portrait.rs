use slint::{Image, SharedPixelBuffer, Rgba8Pixel};

// Theme shows through only the pale matte connected to the outside edge.
// Accumulate premultiplied samples to avoid halos in the software renderer.
pub fn render(image: Image) -> Image {
    let Some(buf)=image.to_rgba8() else {return image};
    let (w,h)=(buf.width() as usize,buf.height() as usize);
    if w!=256 || h!=256 {return image}
    let px=buf.as_bytes();
    let mut mask=vec![false;w*h];
    let mut todo=Vec::new();
    for x in 0..w {todo.extend([x,x+w*(h-1)])}
    for y in 0..h {todo.extend([y*w,y*w+w-1])}
    while let Some(i)=todo.pop(){
        if mask[i] || px[i*4..i*4+3].iter().any(|&v|v<241){continue}
        mask[i]=true;
        if i%w>0 {todo.push(i-1)}
        if i%w<w-1 {todo.push(i+1)}
        if i>=w {todo.push(i-w)}
        if i+w<w*h {todo.push(i+w)}
    }
    let n=33usize;
    let mut out=SharedPixelBuffer::<Rgba8Pixel>::new(n as u32,n as u32);
    for (index,p) in out.make_mut_bytes().chunks_exact_mut(4).enumerate(){
        let (x,y)=(index%n,index/n);
        let mut total=0; let mut sum=[0u32;4];
        for iy in y*h/n..(y+1)*h/n {for ix in x*w/n..(x+1)*w/n {
            let i=iy*w+ix; total+=1;
            if mask[i]{continue}
            let a=px[i*4+3] as u32;
            for c in 0..3 {sum[c]+=px[i*4+c] as u32*a}
            sum[3]+=a;
        }}
        if sum[3]>0 {for c in 0..3 {p[c]=(sum[c]/sum[3]) as u8}}
        p[3]=(sum[3]/total) as u8;
    }
    Image::from_rgba8(out)
}

// A round portrait on white, drawn once per size. The software renderer has
// no rounded clip, so the edge is blended here.
pub fn round(who: &str, image: Image, size: i32) -> Image {
    use std::{cell::RefCell, collections::HashMap};
    thread_local! { static DONE: RefCell<HashMap<(String, i32), Image>> = RefCell::default(); }
    let n = size.clamp(1, 512) as usize;
    let key = (who.to_owned(), n as i32);
    if let Some(done) = DONE.with_borrow(|m| m.get(&key).cloned()) {
        return done;
    }
    let Some(buf) = image.to_rgba8() else {
        return image;
    };
    let (w, h) = (buf.width() as usize, buf.height() as usize);
    if w == 0 || h == 0 {
        return image;
    }
    let px = buf.as_bytes();
    let mut out = SharedPixelBuffer::<Rgba8Pixel>::new(n as u32, n as u32);
    for (index, p) in out.make_mut_bytes().chunks_exact_mut(4).enumerate() {
        let (x, y) = (index % n, index / n);
        let r = n as f32 / 2.;
        let edge = r - (x as f32 + 0.5 - r).hypot(y as f32 + 0.5 - r) + 0.5;
        p[3] = (edge.clamp(0., 1.) * 255.) as u8;
        let (mut sum, mut total) = ([0u32; 3], 0);
        let (x0, y0) = (x * w / n, y * h / n);
        for iy in y0..((y + 1) * h / n).max(y0 + 1) {
            for ix in x0..((x + 1) * w / n).max(x0 + 1) {
                let i = (iy * w + ix) * 4;
                let a = px[i + 3] as u32;
                total += 1;
                for c in 0..3 {
                    sum[c] += (px[i + c] as u32 * a + 255 * (255 - a)) / 255;
                }
            }
        }
        for c in 0..3 {
            p[c] = (sum[c] / total) as u8;
        }
    }
    let done = Image::from_rgba8(out);
    DONE.with_borrow_mut(|m| m.insert(key, done.clone()));
    done
}