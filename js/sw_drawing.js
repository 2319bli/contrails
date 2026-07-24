// Software drawing functions
// used for collision detection, as reading canvas is super slow
// uses global cwidth and cheight for canvas size



// returns alpha value (0-255, or special value 999 if out of bounds) of the pixel

function getPixel(imgData, x, y)
{
    if (x < 0 || y < 0 || x >= cwidth || y >= cheight) return 999; // outer wall

    return imgData[(y * cwidth + x) * 4 + 3];
}



// rgba values should be in the range of 0-255

function putPixel(imgData, x, y, r, g, b, a)
{
    if (x < 0 || y < 0 || x >= cwidth || y >= cheight) return;

    imgData[(y * cwidth + x) * 4 + 0] = r;
    imgData[(y * cwidth + x) * 4 + 1] = g;
    imgData[(y * cwidth + x) * 4 + 2] = b;
    imgData[(y * cwidth + x) * 4 + 3] = a;
}



function drawLine(imgData, x0, y0, x1, y1, alpha)
{
    if (x0 == x1 || y0 == y1) return;

    var dx = Math.abs(x1-x0);
    var dy = Math.abs(y1-y0);
    var sx = (x0 < x1) ? 1 : -1;
    var sy = (y0 < y1) ? 1 : -1;
    var err = dx-dy;

    while(true)
    {
        imgData[(y0 * cwidth + x0) * 4 + 3] = alpha;

        if ((x0==x1) && (y0==y1)) break;
        var e2 = 2*err;
        if (e2 >-dy){ err -= dy;  x0 += sx; }
        if (e2 < dx){ err += dx;  y0 += sy; }
    }
}



function drawLine_multi(imgData, x0, y0, x1, y1, pixels, alpha)
{
    var dx = Math.abs(x1-x0);
    var dy = Math.abs(y1-y0);
    var sx = (x0 < x1) ? 1 : -1;
    var sy = (y0 < y1) ? 1 : -1;
    var err = dx-dy;
    var i;
    var pixelsLength = pixels.length;

    while(true)
    {
        for (i = 0; i < pixelsLength; i+=2)
            if (y0+pixels[i+1] >= 0 && y0+pixels[i+1] < cheight && x0+pixels[i] >= 0 && x0+pixels[i] < cwidth)
                imgData[((y0+pixels[i+1]) * cwidth + (x0+pixels[i])) * 4 + 3] = alpha;

        if ((x0==x1) && (y0==y1)) break;
        var e2 = 2*err;
        if (e2 >-dy){ err -= dy;  x0 += sx; }
        if (e2 < dx){ err += dx;  y0 += sy; }
    }
}



function getLinePixels(x0, y0, x1, y1)
{
    var dx = Math.abs(x1-x0);
    var dy = Math.abs(y1-y0);
    var sx = (x0 < x1) ? 1 : -1;
    var sy = (y0 < y1) ? 1 : -1;
    var err = dx-dy;
    var pixelArray = [];

    while(true)
    {
        pixelArray.push(x0);
        pixelArray.push(y0);

        if ((x0==x1) && (y0==y1)) break;
        var e2 = 2*err;
        if (e2 >-dy){ err -= dy;  x0 += sx; }
        else if (e2 < dx){ err += dx;  y0 += sy; }
    }

    return pixelArray;
}



function drawLineThickness (imgData, x0, y0, x1, y1, thickness, alpha)
{
    if (x0 == x1 && y0 == y1) return;

    var t2 = Math.max ( 0.5, (thickness-1) / 2 );
    var x = x1 - x0;
    var y = y1 - y0;
    var len = Math.sqrt(x * x + y * y);
    x /= len;
    y /= len;

    var i;
    var pixels = getLinePixels(
        - Math.round(y * t2) ,   Math.round(x * t2),
          Math.round(y * t2) , - Math.round(x * t2),
          Math.round(y * t2) , - Math.round(x * t2),
        - Math.round(y * t2) ,   Math.round(x * t2)
    );

    drawLine_multi(imgData, x0, y0, x1, y1, pixels, alpha);
}



function drawCircle(imgData, x0, y0, radius, alpha)
{
    var hline = function (x1, x2 ,y) {
        if (y < 0 || y >= cheight) return;

        for (var x = Math.max(0, x1); x < Math.min(x2, cwidth); x++) imgData[(y * cwidth + x) * 4 + 3] = alpha;
    }

    var error = Math.round(1 - radius);
    var errorY = 1;
    var errorX = Math.round(-2 * radius);
    var x = Math.round(radius), y = 0;
    var prevx = -1;

    hline(x0 - Math.round(radius), x0 + Math.round(radius), y0);
 
    while(y < x)
    {
        if(error >= 0) // >= 0 produces a slimmer circle. =0 produces the circle picture at radius 11 above
        {
            x--;
            errorX += 2;
            error += errorX;
        }
        y++;
        errorY += 2;
        error += errorY;        
        hline(x0 - x, x0 + x, y0 + y);
        hline(x0 - x, x0 + x, y0 - y);
        if (x != prevx) // prevent drawing the same line multiple times
        {
            hline(x0 - y, x0 + y, y0 + x);
            hline(x0 - y, x0 + y, y0 - x);
        }
        prevx = x;
    }
}



function drawCircleAccurate(imgData, x, y, radius, alpha)
{
    var x0 = Math.max( 0, Math.ceil( x - radius) );
    var x1 = Math.min( cwidth, Math.ceil( x + radius) );
    var y0 = Math.max( 0, Math.ceil( y - radius) );
    var y1 = Math.min( cheight, Math.ceil( y + radius) );
    var cx, cy;
    var r2 = Math.pow(radius, 2);

    for (cx = x0; cx < x1; cx++)
    {
        for (cy = y0; cy < y1; cy++)
        {
            if (Math.pow(cx - x, 2) + Math.pow(cy - y, 2) <= r2)
                imgData[(cy * cwidth + cx) * 4 + 3] = alpha;
        }
    }
}