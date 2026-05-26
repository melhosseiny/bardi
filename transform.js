import { DOMParser } from "https://deno.land/x/deno_dom/deno-dom-wasm.ts";

export function Transform(spec) {
  let imgNode = function(node, loading, host = '') {
    // console.log(`imgNode`, node)
    node._type = 'html_block';
    node.literal = '<figure><picture><source srcset="' + host + '/' + node.destination + '"><img ' + (loading === 'lazy' ? ' loading="lazy"' : '') + ' src="' + host + '/' + node.destination + '" alt=""></picture></figure>';
    node.destination = null;
    node._parent._type = 'document';
    return node;
  }

  let imgInHtmlBlock = function(node, loading, host = '') {
    let parser = new DOMParser();
    let doc = parser.parseFromString(node.literal, 'text/html');
    let imgs = doc.querySelectorAll('img');
    [...imgs].map(img => {
      console.log(`imginHtmlBlock`, img.getAttribute("src"));
      const [w, h] = get_image_dimensions(img.getAttribute("src"));
      console.log("aspect ratio", [w, h]);
//      img.setAttribute("width", w);
//      img.setAttribute("height", h);
      console.log(img.getAttribute("src"), host);
      let absPath = host === ''? img.getAttribute("src") : new URL(img.getAttribute("src"), host).href;
      if (loading === 'lazy' && img.getAttribute("loading") !== "eager") {
        img.setAttribute('loading', loading);
      }
      console.log("absPath", absPath);
      img.setAttribute('src', absPath);
      img.setAttribute("srcset", `${absPath.replace(".webp", "_sm.webp")} 320w, ${absPath.replace(".webp", "_md.webp")} 480w, ${absPath.replace(".webp", "_lg.webp")} 720w, ${absPath} 1080w`);

//      let picture = doc.createElement('picture');
//      if (img.getAttribute("slot")) {
//        picture.setAttribute("slot", img.getAttribute("slot"));
//        img.removeAttribute("slot");
//      }
//      let source1 = doc.createElement('source');
//      source1.setAttribute("media", "(max-width: 320px)");
//      source1.setAttribute('srcset', absPath.replace(".webp", "_sm.webp"));
//      let source2 = doc.createElement('source');
//      source2.setAttribute("media", "(max-width: 480px)");
//      source2.setAttribute('srcset', absPath.replace(".webp", "_md.webp"));
//      let source3 = doc.createElement('source');
//      source3.setAttribute("media", "(max-width: 720px)");
//      source3.setAttribute('srcset', absPath.replace(".webp", "_lg.webp"));
//      picture.appendChild(source1);
//      picture.appendChild(source2);
//      picture.appendChild(source3);
//      img.parentNode.insertBefore(picture, img);
//      picture.appendChild(img);

    })
    let serializedDom = doc.body.children[0].outerHTML;
    console.log(serializedDom);
    node.literal = serializedDom;
    return node;
  }

  let videoInHtmlBlock = function(node, loading, host = '') {
    let parser = new DOMParser();
    let doc = parser.parseFromString(node.literal, 'text/html');
    let sources = doc.querySelectorAll('video source');

    [...sources].map(source => {
      let absPath = host === ''? source.getAttribute("src") : new URL(source.getAttribute("src"), host).href;
      source.setAttribute("src", absPath);

      let serializedDom = doc.body.children[0].outerHTML;
      console.log(serializedDom);
      node.literal = serializedDom;
      return node;
    })

    return node;
  }

  let escape = function(node) {
    console.log(node.literal
                .replace(/&/g, '&amp;')    // Escape ampersand
                .replace(/</g, '&lt;')     // Escape less-than
                .replace(/>/g, '&gt;')     // Escape greater-than
                .replace(/"/g, '&quot;')   // Escape double-quote
                .replace(/'/g, '&#39;'))   // Escape single-quote
    return node.literal.textContent;
  }
  
  return Object.freeze({
    imgNode,
    imgInHtmlBlock,
    videoInHtmlBlock,
    escape
  });
}

const get_image_dimensions = (path) => {
  const sips_cmd = new Deno.Command("sips", { args: ["-g", "all", path] }).outputSync();
  const sips_out = new TextDecoder().decode(sips_cmd.stdout);
  const w = sips_out.match(/pixelWidth:\s*(\d+)/)[1];
  const h = sips_out.match(/pixelHeight:\s*(\d+)/)[1];
  return [w, h];
}
